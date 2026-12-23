//! Static, pre-execution guardrail scan of a bundle's compose file -- section F of the Phase 1
//! plan (`docs/security-model.md`). Runs BEFORE any `docker` command; any violation is a hard,
//! fail-closed reject. Deliberately conservative: an unrecognized/ambiguous compose construct is
//! treated as a violation (reject), never silently allowed through.
//!
//! Encodes conventions this operator already applies by hand across every other deployment in
//! this workspace (kali-desktop, sort-demo, webconference-demo, and litellm-proxy itself): no
//! published host ports beyond `127.0.0.1`, no `privileged`/dangerous capabilities/host
//! namespaces, no host path bind mounts outside the bundle's own directory.

use serde_yaml::Value;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Violation {
    pub service: String,
    pub rule: &'static str,
    pub detail: String,
}

/// Per-call knobs for [`scan_compose_with`]. `Default` is the strict profile
/// `installer_engine::activate` applies; a caller with a documented reason (e.g. a registry
/// rendering an advisory verdict for a legacy catalogue) may soften individual rules, but never
/// silently -- the softened policy is a value it passes explicitly.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct GuardrailPolicy {
    /// F.15: every `image:` must be pinned by an `@sha256:<64 hex>` digest, so the bytes that run
    /// are the bytes the publisher signed against, not whatever a mutable tag points at today.
    pub require_image_digest: bool,
}

impl Default for GuardrailPolicy {
    fn default() -> Self {
        GuardrailPolicy { require_image_digest: true }
    }
}

/// Parse and scan a compose file's raw text under the strict default [`GuardrailPolicy`].
/// `bundle_dir` is the unpacked bundle's own root -- the only host paths a bind mount may resolve
/// inside.
pub fn scan_compose(compose_yaml: &str, bundle_dir: &Path) -> Result<Vec<Violation>, String> {
    scan_compose_with(GuardrailPolicy::default(), compose_yaml, bundle_dir)
}

/// [`scan_compose`] with an explicit policy. Rule order per service is fixed (F.1, F.2, F.3
/// volumes/build/env_file, then F.8 build network, F.15 image digest, F.16 runtime hardening) so
/// a caller reporting only the first violation sees the most severe class first.
pub fn scan_compose_with(policy: GuardrailPolicy, compose_yaml: &str, bundle_dir: &Path) -> Result<Vec<Violation>, String> {
    let doc: Value = serde_yaml::from_str(compose_yaml).map_err(|e| format!("invalid compose YAML: {e}"))?;
    let top = doc.as_mapping().ok_or_else(|| "compose file is not a YAML mapping".to_string())?;
    let services = top
        .get("services")
        .and_then(Value::as_mapping)
        .ok_or_else(|| "compose file has no top-level `services:` mapping".to_string())?;

    let mut violations = Vec::new();
    // The scan must see the document Docker Compose runs. Constructs where the two readers
    // differ (merge keys, tags) or that Compose resolves at run time (interpolation) are
    // rejected here, before any value-level rule trusts what it reads.
    check_document_shape(&doc, &mut violations);
    check_top_level(top, bundle_dir, &mut violations);

    for (name, svc) in services {
        let name = name.as_str().unwrap_or("<unnamed>").to_string();
        let Some(svc_map) = svc.as_mapping() else {
            violations.push(violation(&name, "F.0-service-not-a-mapping", format!("service body is {svc:?}, expected a mapping")));
            continue;
        };
        if !service_name_ok(&name) {
            violations.push(violation(&name, "F.0-service-name", "service names must match [A-Za-z0-9][A-Za-z0-9._-]*"));
        }
        check_service_keys(&name, svc_map, &mut violations);
        check_ports(&name, svc, &mut violations);
        check_dangerous_flags(&name, svc, &mut violations);
        check_volumes(&name, svc, bundle_dir, &mut violations);
        check_build(&name, svc, bundle_dir, &mut violations);
        check_env_file(&name, svc, bundle_dir, &mut violations);
        check_build_network(&name, svc, &mut violations);
        if policy.require_image_digest {
            check_image_digest(&name, svc, &mut violations);
        }
        check_runtime_hardening(&name, svc, &mut violations);
        check_service_structures(&name, svc, &mut violations);
    }
    Ok(violations)
}

/// Top-level keys a bundle's compose file may use. Everything else (`include`, `x-*`, ...) is
/// rejected: deny by default.
const TOP_LEVEL_KEYS: &[&str] = &["services", "networks", "volumes", "secrets", "configs", "name", "version"];

/// Service keys a bundle may use. Derived from what the repository's own bundles, examples and
/// test fixtures use (`image build command entrypoint environment env_file ports volumes tmpfs
/// networks depends_on healthcheck restart user read_only cap_drop security_opt pids_limit
/// mem_limit deploy`) plus harmless common keys. Keys that grant host access (`devices`,
/// `volumes_from`, `extends`, `uts`, `cgroup*`, `sysctls`, `container_name`, ...) are NOT here.
/// `privileged`, `cap_add`, `network_mode`, `pid`, `ipc` are accepted only with the narrow
/// values checked in [`check_dangerous_flags`].
const SERVICE_KEYS: &[&str] = &[
    "image", "build", "command", "entrypoint", "environment", "env_file", "ports", "expose", "volumes", "tmpfs",
    "networks", "depends_on", "healthcheck", "restart", "user", "working_dir", "hostname", "domainname", "labels",
    "stop_signal", "stop_grace_period", "init", "tty", "stdin_open", "read_only", "cap_drop", "cap_add",
    "security_opt", "pids_limit", "mem_limit", "memswap_limit", "mem_reservation", "cpus", "cpu_shares", "shm_size",
    "ulimits", "deploy", "secrets", "configs", "extra_hosts", "dns", "platform", "pull_policy", "profiles",
    "privileged", "network_mode", "pid", "ipc",
];

/// Service keys whose value may use `${VAR}` interpolation: they only shape what runs INSIDE the
/// (already confined) container. Every other key must be literal -- a `${VAR:-default}` is
/// resolved by Compose from the environment at run time, so the scan can never know the value.
const INTERPOLATION_OK_KEYS: &[&str] = &[
    "command", "entrypoint", "environment", "healthcheck", "labels", "user", "working_dir", "hostname", "domainname",
    "extra_hosts", "stop_signal", "stop_grace_period",
];

fn service_name_ok(name: &str) -> bool {
    let mut chars = name.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_alphanumeric())
        && chars.all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
}

fn contains_interpolation(v: &Value) -> bool {
    match v {
        Value::String(s) => s.contains('$'),
        Value::Sequence(seq) => seq.iter().any(contains_interpolation),
        Value::Mapping(m) => m.iter().any(|(k, v)| contains_interpolation(k) || contains_interpolation(v)),
        Value::Tagged(t) => contains_interpolation(&t.value),
        _ => false,
    }
}

/// Reject, anywhere in the document: YAML merge keys (`<<`; serde_yaml leaves them as an
/// ordinary key while Compose applies them, so a service can look harmless to the scan and run
/// privileged), tagged values (`!reset`, `!override`, ...), and non-string mapping keys.
fn check_document_shape(doc: &Value, out: &mut Vec<Violation>) {
    fn walk(v: &Value, path: &str, out: &mut Vec<Violation>) {
        let service = || {
            path.strip_prefix("services.").map(|r| r.split('.').next().unwrap_or("")).unwrap_or("<document>").to_string()
        };
        match v {
            Value::Tagged(t) => {
                out.push(violation(&service(), "F.0-yaml-tag", format!("{path}: tagged value `{}` is not allowed", t.tag)));
            }
            Value::Sequence(seq) => {
                for (i, x) in seq.iter().enumerate() {
                    walk(x, &format!("{path}[{i}]"), out);
                }
            }
            Value::Mapping(m) => {
                for (k, x) in m {
                    match k.as_str() {
                        Some("<<") => out.push(violation(
                            &service(),
                            "F.0-yaml-merge-key",
                            format!("{path}: YAML merge key `<<` is not allowed (the scan and Compose would read different documents)"),
                        )),
                        Some(key) => walk(x, &if path.is_empty() { key.to_string() } else { format!("{path}.{key}") }, out),
                        None => out.push(violation(&service(), "F.0-non-string-key", format!("{path}: mapping key {k:?} is not a string"))),
                    }
                }
            }
            _ => {}
        }
    }
    walk(doc, "", out);
}

fn top_violation(rule: &'static str, detail: impl Into<String>) -> Violation {
    violation("<top-level>", rule, detail)
}

/// Top-level keys and the `networks`/`volumes`/`secrets`/`configs` sections. Each of them can
/// reach the host without any service key looking dangerous: an `external` network or volume
/// joins one that belongs to someone else, a `local` volume with `driver_opts` is a bind mount,
/// a secret/config `file:` reads any host path, `environment:` copies an agent env var.
fn check_top_level(top: &serde_yaml::Mapping, bundle_dir: &Path, out: &mut Vec<Violation>) {
    for (k, v) in top {
        let Some(key) = k.as_str() else { continue };
        if !TOP_LEVEL_KEYS.contains(&key) {
            out.push(top_violation(
                "F.0-top-level-key-not-allowed",
                format!("top-level key `{key}` is not allowed (allowed: {})", TOP_LEVEL_KEYS.join(", ")),
            ));
            continue;
        }
        if key != "services" && contains_interpolation(v) {
            out.push(top_violation("F.0-interpolation-in-security-key", format!("top-level `{key}` must be literal, found `$`")));
        }
    }
    let entries = |name: &str, out: &mut Vec<Violation>| -> Vec<(String, serde_yaml::Mapping)> {
        let mut v = Vec::new();
        match top.get(name) {
            None | Some(Value::Null) => {}
            Some(Value::Mapping(m)) => {
                for (k, def) in m {
                    let k = k.as_str().unwrap_or("<unnamed>").to_string();
                    match def {
                        Value::Null => v.push((k, serde_yaml::Mapping::new())),
                        Value::Mapping(d) => v.push((k, d.clone())),
                        other => out.push(top_violation("F.4-top-level-entry", format!("{name}.{k} is {other:?}, expected a mapping or empty"))),
                    }
                }
            }
            Some(other) => out.push(top_violation("F.4-top-level-entry", format!("`{name}` is {other:?}, expected a mapping"))),
        }
        v
    };
    let key_of = |k: &Value| k.as_str().unwrap_or("").to_string();

    for (name, def) in entries("networks", out) {
        for (k, v) in &def {
            match key_of(k).as_str() {
                "driver" if v.as_str() == Some("bridge") => {}
                "internal" if v.is_bool() => {}
                "labels" => {}
                "external" => out.push(top_violation("F.4-external-network", format!("networks.{name}.external joins a network the bundle does not own"))),
                other => out.push(top_violation("F.4-network-key-not-allowed", format!("networks.{name}.{other} is not allowed (allowed: driver: bridge, internal, labels)"))),
            }
        }
    }
    for (name, def) in entries("volumes", out) {
        for (k, v) in &def {
            match key_of(k).as_str() {
                "driver" if v.as_str() == Some("local") => {}
                "labels" => {}
                "driver_opts" => out.push(top_violation("F.3-volume-driver-opts", format!("volumes.{name}.driver_opts can turn a volume into a host bind mount"))),
                "external" => out.push(top_violation("F.3-external-volume", format!("volumes.{name}.external mounts a volume the bundle does not own"))),
                other => out.push(top_violation("F.3-volume-key-not-allowed", format!("volumes.{name}.{other} is not allowed (allowed: driver: local, labels)"))),
            }
        }
    }
    for kind in ["secrets", "configs"] {
        for (name, def) in entries(kind, out) {
            let mut has_source = false;
            for (k, v) in &def {
                match key_of(k).as_str() {
                    "file" => {
                        has_source = true;
                        match v.as_str() {
                            Some(f) if !f.starts_with('~') => {
                                let rule = if kind == "secrets" { "F.3-secret-file-escapes-bundle" } else { "F.3-config-file-escapes-bundle" };
                                let mut inner = Vec::new();
                                check_one_source_with_rule(&format!("<{kind}.{name}>"), f, bundle_dir, &mut inner, rule);
                                out.extend(inner.into_iter().map(|mut x| {
                                    x.service = "<top-level>".to_string();
                                    x.detail = format!("{kind}.{name}.file: {}", x.detail);
                                    x
                                }));
                            }
                            _ => out.push(top_violation("F.3-secret-file-unrecognized", format!("{kind}.{name}.file must be a plain path inside the bundle, got {v:?}"))),
                        }
                    }
                    "content" => has_source = true,
                    "labels" => {}
                    other => out.push(top_violation(
                        "F.3-secret-source-not-allowed",
                        format!("{kind}.{name}.{other} is not allowed (only `file` inside the bundle or inline `content`; `environment`/`external` read host state)"),
                    )),
                }
            }
            if !has_source {
                out.push(top_violation("F.3-secret-source-not-allowed", format!("{kind}.{name} has neither `file` nor `content`")));
            }
        }
    }
}

/// Deny-by-default over the service's own keys, plus the literal-value rule.
fn check_service_keys(service: &str, svc: &serde_yaml::Mapping, out: &mut Vec<Violation>) {
    for (k, v) in svc {
        let Some(key) = k.as_str() else { continue };
        if key == "userns_mode" {
            out.push(violation(service, "F.2-userns-mode", "userns_mode present"));
            continue;
        }
        if !SERVICE_KEYS.contains(&key) {
            out.push(violation(
                service,
                "F.0-service-key-not-allowed",
                format!("key `{key}` is not on the allowlist{}", denied_key_hint(key)),
            ));
            continue;
        }
        if !INTERPOLATION_OK_KEYS.contains(&key) && contains_interpolation(v) {
            out.push(violation(
                service,
                "F.0-interpolation-in-security-key",
                format!("`{key}` contains `$` interpolation; this key must be literal because Compose resolves ${{VAR:-default}} from the environment at run time"),
            ));
        }
    }
}

fn denied_key_hint(key: &str) -> &'static str {
    match key {
        "devices" | "device_cgroup_rules" | "gpus" => " (host devices)",
        "extends" => " (pulls in a document the scan does not read)",
        "volumes_from" => " (shares another container's mounts)",
        "container_name" => " (can collide with protected container names)",
        "uts" | "cgroup" | "cgroup_parent" | "runtime" | "sysctls" | "group_add" => " (host namespace / kernel settings)",
        "links" | "external_links" => " (reaches containers outside the bundle)",
        "logging" => " (log drivers can ship output off-host)",
        _ => "",
    }
}

/// Shape checks for the nested structures whose keys can carry host access: `build`, long-syntax
/// `volumes`, `deploy`, service `networks`/`secrets`/`configs`.
fn check_service_structures(service: &str, svc: &Value, out: &mut Vec<Violation>) {
    if let Some(deploy) = svc.get("deploy").filter(|d| !d.is_null()) {
        let allowed_nested = |v: &Value, allowed: &[&str], path: &str, out: &mut Vec<Violation>| -> bool {
            match v.as_mapping() {
                Some(m) => {
                    for k in m.keys().filter_map(Value::as_str) {
                        if !allowed.contains(&k) {
                            out.push(violation(service, "F.0-deploy-key-not-allowed", format!("{path}.{k} is not allowed (allowed: {})", allowed.join(", "))));
                        }
                    }
                    true
                }
                None => {
                    out.push(violation(service, "F.0-deploy-key-not-allowed", format!("{path} must be a mapping")));
                    false
                }
            }
        };
        if allowed_nested(deploy, &["resources", "replicas", "restart_policy"], "deploy", out) {
            if let Some(res) = deploy.get("resources").filter(|r| !r.is_null()) {
                if allowed_nested(res, &["limits", "reservations"], "deploy.resources", out) {
                    for part in ["limits", "reservations"] {
                        if let Some(p) = res.get(part).filter(|p| !p.is_null()) {
                            allowed_nested(p, &["cpus", "memory", "pids"], &format!("deploy.resources.{part}"), out);
                        }
                    }
                }
            }
        }
    }
    if let Some(nets) = svc.get("networks").filter(|n| !n.is_null()) {
        let ok = match nets {
            Value::Sequence(seq) => seq.iter().all(Value::is_string),
            Value::Mapping(m) => m.values().all(|v| {
                v.is_null()
                    || v.as_mapping().map(|d| d.keys().filter_map(Value::as_str).all(|k| matches!(k, "aliases" | "ipv4_address" | "ipv6_address" | "priority"))).unwrap_or(false)
            }),
            _ => false,
        };
        if !ok {
            out.push(violation(service, "F.4-service-networks-unrecognized", "networks must be a list of names or a mapping with only aliases/ipv4_address/ipv6_address/priority"));
        }
    }
    for key in ["secrets", "configs"] {
        if let Some(v) = svc.get(key).filter(|v| !v.is_null()) {
            let ok = v.as_sequence().map(|seq| {
                seq.iter().all(|e| {
                    e.is_string() || e.as_mapping().map(|m| m.keys().filter_map(Value::as_str).all(|k| matches!(k, "source" | "target" | "uid" | "gid" | "mode"))).unwrap_or(false)
                })
            });
            if ok != Some(true) {
                out.push(violation(service, "F.3-service-secrets-unrecognized", format!("{key} must be a list of names or {{source,target,uid,gid,mode}} mappings")));
            }
        }
    }
}

/// `svc[key]` as a sequence; absent/null is "nothing declared", any other shape is a violation
/// (a scalar or mapping where Compose expects a list must not silently skip the rule).
fn seq_or_violation<'a>(service: &str, svc: &'a Value, key: &str, out: &mut Vec<Violation>) -> Option<&'a Vec<Value>> {
    match svc.get(key) {
        None | Some(Value::Null) => None,
        Some(Value::Sequence(seq)) => Some(seq),
        Some(other) => {
            out.push(violation(service, "F.0-unrecognized-shape", format!("`{key}` must be a list, got {other:?}")));
            None
        }
    }
}

/// F.1: every published port must be explicitly bound to `127.0.0.1`/`localhost`. Absence of an
/// explicit bind address is a REJECT, not an allow -- Docker defaults an unqualified host port to
/// `0.0.0.0`, and that default is exactly the exposure this rule exists to prevent.
fn check_ports(service: &str, svc: &Value, out: &mut Vec<Violation>) {
    let Some(ports) = seq_or_violation(service, svc, "ports", out) else { return };
    for p in ports {
        let ok = match p {
            Value::String(s) => port_string_is_loopback_only(s),
            Value::Number(_) => false, // bare container-port-as-number publishes host-wide
            Value::Mapping(m) => m
                .get(Value::String("host_ip".into()))
                .and_then(Value::as_str)
                .map(is_loopback_host)
                .unwrap_or(false), // long syntax with no host_ip -- reject, same as short syntax
            _ => false,
        };
        if !ok {
            out.push(Violation {
                service: service.to_string(),
                rule: "F.1-non-loopback-port",
                detail: format!("{p:?}"),
            });
        }
    }
}

fn is_loopback_host(h: &str) -> bool {
    h == "127.0.0.1" || h == "localhost" || h == "::1"
}

fn port_string_is_loopback_only(s: &str) -> bool {
    // Short syntax: "host_ip:host_port:container_port" | "host_port:container_port" | "container_port[/proto]"
    let parts: Vec<&str> = s.split(':').collect();
    match parts.len() {
        3 => is_loopback_host(parts[0]),
        _ => false, // 1 or 2 parts always publishes to 0.0.0.0 by Docker's own default
    }
}

/// F.2: `privileged`, dangerous `cap_add`, and any host-namespace sharing. Presence alone is a
/// reject, regardless of value, except `privileged` which is only dangerous when true and
/// `cap_add`/`security_opt` which are dangerous only when non-empty/matching -- Phase 1 has no
/// legitimate use for any of these in a manifest-installed service.
fn check_dangerous_flags(service: &str, svc: &Value, out: &mut Vec<Violation>) {
    match svc.get("privileged") {
        None | Some(Value::Null) | Some(Value::Bool(false)) => {}
        Some(Value::Bool(true)) => out.push(violation(service, "F.2-privileged", "privileged: true")),
        Some(other) => out.push(violation(service, "F.2-privileged", format!("privileged must be a literal boolean, got {other:?}"))),
    }
    match svc.get("cap_add") {
        None | Some(Value::Null) => {}
        Some(Value::Sequence(caps)) if caps.is_empty() => {}
        Some(other) => out.push(violation(service, "F.2-cap-add", format!("{other:?}"))),
    }
    // Namespaces: only the isolated values pass; `host`, `container:`/`service:` joins and
    // anything unrecognized are rejected.
    for (key, safe) in [("network_mode", &["none", "bridge"][..]), ("pid", &[][..]), ("ipc", &["private", "none"][..])] {
        match svc.get(key) {
            None | Some(Value::Null) => {}
            Some(Value::String(v)) if v == "host" => out.push(violation(service, "F.2-host-namespace", format!("{key}: host"))),
            Some(Value::String(v)) if safe.contains(&v.as_str()) => {}
            Some(other) => out.push(violation(
                service,
                "F.2-namespace-unsupported",
                format!("{key}: {other:?} -- only {} is accepted", if safe.is_empty() { "an absent key".to_string() } else { safe.join(" / ") }),
            )),
        }
    }
    match svc.get("security_opt") {
        None | Some(Value::Null) => {}
        Some(Value::Sequence(opts)) => {
            for o in opts {
                match o.as_str() {
                    Some(
                        "no-new-privileges"
                        | "no-new-privileges:true"
                        | "no-new-privileges=true"
                        | "apparmor:docker-default"
                        | "apparmor=docker-default",
                    ) => {}
                    Some(s) if s.to_lowercase().contains("unconfined") => {
                        out.push(violation(service, "F.2-seccomp-unconfined", s.to_string()))
                    }
                    other => out.push(violation(
                        service,
                        "F.2-security-opt-unsupported",
                        format!("{other:?} -- only no-new-privileges and the default apparmor profile are accepted"),
                    )),
                }
            }
        }
        Some(other) => out.push(violation(service, "F.2-security-opt-unsupported", format!("security_opt must be a list, got {other:?}"))),
    }
}

/// F.3: host path bind mounts must resolve inside `bundle_dir`. Named volumes (no path
/// separator) are always fine; the Docker socket path is always rejected outright even if it
/// were somehow made to resolve inside the bundle dir (it never legitimately would).
fn check_volumes(service: &str, svc: &Value, bundle_dir: &Path, out: &mut Vec<Violation>) {
    let Some(volumes) = seq_or_violation(service, svc, "volumes", out) else { return };
    for v in volumes {
        match v {
            Value::String(s) => {
                // Short syntax `source:target[:mode]`; `$` is already rejected for this key, so a
                // plain split on the first `:` is exact.
                let source = s.split(':').next().unwrap_or("");
                check_one_source(service, source, bundle_dir, out);
            }
            Value::Mapping(m) => {
                const LONG_KEYS: &[&str] = &["type", "source", "target", "read_only", "bind", "volume", "tmpfs", "consistency"];
                for k in m.keys().filter_map(Value::as_str) {
                    if !LONG_KEYS.contains(&k) {
                        out.push(violation(service, "F.3-volume-unrecognized", format!("long-syntax key `{k}` is not allowed")));
                    }
                }
                let ty = m.get(Value::String("type".into())).and_then(Value::as_str);
                if !matches!(ty, Some("bind" | "volume" | "tmpfs")) {
                    out.push(violation(service, "F.3-volume-unrecognized", format!("long-syntax `type` must be bind, volume or tmpfs, got {ty:?}")));
                }
                match m.get(Value::String("source".into())) {
                    Some(Value::String(source)) => check_one_source(service, source, bundle_dir, out),
                    None if ty == Some("bind") => out.push(violation(service, "F.3-volume-unrecognized", "bind mount without `source`")),
                    None => {}
                    Some(other) => out.push(violation(service, "F.3-volume-unrecognized", format!("`source` must be a string, got {other:?}"))),
                }
            }
            other => out.push(violation(service, "F.3-volume-unrecognized", format!("{other:?}"))),
        }
    }
}

fn check_one_source(service: &str, source: &str, bundle_dir: &Path, out: &mut Vec<Violation>) {
    // `~` expands to $HOME in a shell, but whether/how Compose expands it in a volume source is
    // version-dependent -- treated as unresolvable rather than silently allowed.
    if source.starts_with('~') {
        out.push(violation(
            service,
            "F.3-volume-unresolvable-tilde",
            format!("{source} -- ~ expansion is not vetted at scan time"),
        ));
        return;
    }
    // A named volume (no leading `/`, `./`, `../`) is never a host path -- always fine.
    let looks_like_path = source.starts_with('/') || source.starts_with('.');
    if !looks_like_path {
        return;
    }
    if source.trim_end_matches('/') == "/var/run/docker.sock" {
        out.push(violation(service, "F.3-docker-socket-mount", source.to_string()));
        return;
    }
    check_one_source_with_rule(service, source, bundle_dir, out, "F.3-host-path-escapes-bundle");
}

/// Shared escape check behind [`check_one_source`] (`volumes:`) and [`check_build`]
/// (`build.context`): does `source`, resolved against `bundle_dir`, still resolve inside it.
fn check_one_source_with_rule(
    service: &str,
    source: &str,
    bundle_dir: &Path,
    out: &mut Vec<Violation>,
    rule: &'static str,
) {
    let resolved = normalize(&bundle_dir.join(source));
    let bundle_dir_norm = normalize(bundle_dir);
    if !resolved.starts_with(&bundle_dir_norm) {
        out.push(violation(
            service,
            rule,
            format!("{source} -> {} (outside {})", resolved.display(), bundle_dir_norm.display()),
        ));
    }
}

/// F.3 (build variant): `build.context` is exactly as capable of reading arbitrary host files as
/// a `volumes:` bind mount is -- everything under the resolved context directory is tarred up and
/// sent to the docker daemon as the build context, and any `COPY`/`ADD` in the (unvetted, F.8)
/// Dockerfile can pull those bytes straight into the built image. `check_volumes` above already
/// rejects a host path escaping the bundle; `build:` needed the identical check and never had it.
/// Short string form (`build: ./sub`) and long mapping form (`build: {context: ./sub, ...}`) both
/// covered. A context that isn't a local path at all (a git/http(s) URL) is rejected outright --
/// Phase 1 has no vetting story for a remote build context any more than it does for `RUN` steps.
fn check_build(service: &str, svc: &Value, bundle_dir: &Path, out: &mut Vec<Violation>) {
    let Some(build) = svc.get("build") else { return };
    if let Value::Mapping(m) = build {
        // Everything that lets a build reach outside its own context or the daemon's defaults
        // (`additional_contexts`, `ssh`, `secrets`, `entitlements`, `dockerfile_inline`, ...) is
        // simply not on the list.
        const BUILD_KEYS: &[&str] = &["context", "dockerfile", "network", "args", "target", "labels"];
        for k in m.keys().filter_map(Value::as_str) {
            if !BUILD_KEYS.contains(&k) {
                out.push(violation(service, "F.3-build-key-not-allowed", format!("build.{k} is not allowed (allowed: {})", BUILD_KEYS.join(", "))));
            }
        }
        if let Some(df) = m.get(Value::String("dockerfile".into())) {
            let ok = df.as_str().map(|d| {
                let p = Path::new(d);
                // Not `is_absolute()`: on Windows `/etc/x` and `C:x` are not absolute, yet leave the bundle.
                p.components().all(|c| matches!(c, std::path::Component::Normal(_) | std::path::Component::CurDir))
            });
            if ok != Some(true) {
                out.push(violation(service, "F.3-build-dockerfile-escapes-bundle", format!("build.dockerfile {df:?} must be a relative path without `..`")));
            }
        }
    }
    let context = match build {
        Value::String(s) => Some(s.as_str()),
        Value::Mapping(m) => m.get(Value::String("context".into())).and_then(Value::as_str),
        _ => None,
    };
    let Some(context) = context else {
        out.push(violation(service, "F.3-build-context-unrecognized", format!("{build:?}")));
        return;
    };
    let looks_like_local_path = context.starts_with('/') || context.starts_with('.');
    if !looks_like_local_path {
        out.push(violation(
            service,
            "F.3-build-context-not-local",
            format!("{context} -- remote/URL build contexts have no vetting story in Phase 1"),
        ));
        return;
    }
    check_one_source_with_rule(service, context, bundle_dir, out, "F.3-build-context-escapes-bundle");
}

/// F.3 (env_file variant): `env_file:` reads an arbitrary host file's lines straight into the
/// container's environment -- the exact same host-file-read primitive `volumes:` and
/// `build.context` already guard against (see `check_one_source`/`check_build` above), just
/// without a bind mount. A path escaping `bundle_dir` here (e.g. a sibling project's `.env`) lets
/// an unvetted manifest exfiltrate host secrets into the container's env, where the manifest's own
/// (equally unvetted, F.8) application code can do anything with them. Short string form
/// (`env_file: ./local.env`), sequence-of-strings form, and the long mapping form
/// (`env_file: [{path: ./local.env, required: true}]`) are all covered.
fn check_env_file(service: &str, svc: &Value, bundle_dir: &Path, out: &mut Vec<Violation>) {
    let Some(env_file) = svc.get("env_file") else { return };
    let entries: Vec<&Value> = match env_file {
        Value::Sequence(seq) => seq.iter().collect(),
        single => vec![single],
    };
    for entry in entries {
        let path = match entry {
            Value::String(s) => Some(s.as_str()),
            Value::Mapping(m) => m.get(Value::String("path".into())).and_then(Value::as_str),
            _ => None,
        };
        let Some(path) = path else {
            out.push(violation(service, "F.3-env-file-unrecognized", format!("{entry:?}")));
            continue;
        };
        check_one_source_with_rule(service, path, bundle_dir, out, "F.3-env-file-escapes-bundle");
    }
}

/// F.8 (scimbe/ct-agent#183, phase 1): a `build:` runs arbitrary Dockerfile `RUN` steps inside
/// the Docker daemon, which ct-agent cannot sandbox -- the ONE thing the compose file can take
/// away from those steps is the network. A `build` must therefore be the mapping form with
/// `network: none` (`build.network` is a first-class compose key); the short string form
/// (`build: ./dir`) cannot express it and is rejected for that reason, not for its context.
fn check_build_network(service: &str, svc: &Value, out: &mut Vec<Violation>) {
    let Some(build) = svc.get("build") else { return };
    let network = build.as_mapping().and_then(|m| m.get(Value::String("network".into()))).and_then(Value::as_str);
    if network != Some("none") {
        out.push(violation(
            service,
            "F.8-build-network-not-none",
            match network {
                Some(other) => format!("build.network: {other} -- a build must declare `network: none`"),
                None => "build has no `network: none` (use the mapping form: build: {context: ./dir, network: none})".to_string(),
            },
        ));
    }
}

/// F.15: `image:` must be pinned by digest -- `name[:tag]@sha256:<64 hex>` -- so the image bytes
/// are fixed at signing time. A mutable tag (`:latest`, `:main-latest`, even `:16-alpine`) can be
/// repointed upstream between signing and install, which is exactly the supply-chain residual the
/// threat table carried since Phase 1.
fn check_image_digest(service: &str, svc: &Value, out: &mut Vec<Violation>) {
    let Some(image) = svc.get("image") else { return };
    let Some(image) = image.as_str() else {
        out.push(violation(service, "F.15-image-not-digest-pinned", format!("{image:?} -- image must be a string")));
        return;
    };
    if !image_is_digest_pinned(image) {
        out.push(violation(
            service,
            "F.15-image-not-digest-pinned",
            format!("{image} -- pin it as name@sha256:<64 hex digits>"),
        ));
    }
}

fn image_is_digest_pinned(image: &str) -> bool {
    match image.rsplit_once("@sha256:") {
        Some((name, digest)) => !name.is_empty() && digest.len() == 64 && digest.bytes().all(|b| b.is_ascii_hexdigit()),
        None => false,
    }
}

/// F.16 (scimbe/ct-agent#183, phase 1): the runtime hardening every manifest-installed service
/// must declare -- read-only rootfs, every capability dropped, no privilege escalation, a pid
/// bound and a memory bound. Each missing key is its own named violation so the operator (and
/// `installer_engine::plan`'s `compose_overrides`) can say exactly which line to add.
fn check_runtime_hardening(service: &str, svc: &Value, out: &mut Vec<Violation>) {
    if svc.get("read_only").and_then(Value::as_bool) != Some(true) {
        out.push(violation(service, "F.16-missing-read-only", "add `read_only: true`"));
    }
    let drops_all = svc
        .get("cap_drop")
        .and_then(Value::as_sequence)
        .map(|caps| caps.iter().any(|c| c.as_str().map(|s| s.eq_ignore_ascii_case("ALL")).unwrap_or(false)))
        .unwrap_or(false);
    if !drops_all {
        out.push(violation(service, "F.16-missing-cap-drop-all", "add `cap_drop: [ALL]`"));
    }
    let no_new_privs = svc
        .get("security_opt")
        .and_then(Value::as_sequence)
        .map(|opts| {
            opts.iter().any(|o| {
                matches!(o.as_str(), Some("no-new-privileges") | Some("no-new-privileges:true") | Some("no-new-privileges=true"))
            })
        })
        .unwrap_or(false);
    if !no_new_privs {
        out.push(violation(service, "F.16-missing-no-new-privileges", "add `security_opt: [\"no-new-privileges:true\"]`"));
    }
    let pids_ok = svc.get("pids_limit").and_then(Value::as_i64).map(|n| n > 0).unwrap_or(false);
    if !pids_ok {
        out.push(violation(service, "F.16-missing-pids-limit", "add `pids_limit: <positive integer>`"));
    }
    // `0` means "no limit" to Docker, so it is not a bound.
    let mem_limit = svc
        .get("mem_limit")
        .map(|v| match v {
            Value::String(s) => !s.trim().is_empty() && s.trim().trim_end_matches(|c: char| c.is_ascii_alphabetic()).parse::<f64>().map(|n| n > 0.0).unwrap_or(true),
            Value::Number(n) => n.as_i64().map(|n| n > 0).unwrap_or(false),
            _ => false,
        })
        .unwrap_or(false);
    let deploy_memory = svc
        .get("deploy")
        .and_then(|d| d.get("resources"))
        .and_then(|r| r.get("limits"))
        .and_then(|l| l.get("memory"))
        .is_some();
    if !mem_limit && !deploy_memory {
        out.push(violation(service, "F.16-missing-mem-limit", "add `mem_limit: <size>` (or deploy.resources.limits.memory)"));
    }
}

/// Lexical `..`/`.`-component normalization (no filesystem access, no symlink resolution --
/// deliberate: the bundle dir may not exist yet at scan time, and this only needs to catch a
/// textual escape, not a symlink-based one, which docker itself will refuse to traverse outside
/// a bind mount's declared source in the same way a normal bind mount always has).
fn normalize(p: &Path) -> PathBuf {
    let mut out = PathBuf::new();
    for comp in p.components() {
        match comp {
            std::path::Component::ParentDir => {
                out.pop();
            }
            std::path::Component::CurDir => {}
            other => out.push(other),
        }
    }
    out
}

fn violation(service: &str, rule: &'static str, detail: impl Into<String>) -> Violation {
    Violation { service: service.to_string(), rule, detail: detail.into() }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bundle() -> PathBuf {
        PathBuf::from("/scratch/bundle-abc")
    }

    const DIGEST: &str = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

    /// One service body carrying every key the F.15/F.16 rules require, so a test about ONE rule
    /// asserts that rule alone. `extra` is appended verbatim (4-space-indented lines, `\n`-ended).
    fn hardened_service(name: &str, extra: &str) -> String {
        format!(
            "services:\n  {name}:\n    image: example.invalid/app@sha256:{DIGEST}\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 256m\n{extra}"
        )
    }

    /// Same, for a service built from the bundle (`build:` instead of `image:`).
    fn hardened_build_service(name: &str, context: &str, extra: &str) -> String {
        format!(
            "services:\n  {name}:\n    build:\n      context: {context}\n      network: none\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 256m\n{extra}"
        )
    }

    fn rules(v: &[Violation]) -> Vec<&'static str> {
        v.iter().map(|v| v.rule).collect()
    }

    #[test]
    fn loopback_bound_port_is_allowed() {
        let yaml = hardened_service("web", "    ports:\n      - \"127.0.0.1:4101:4000\"\n");
        assert!(scan_compose(&yaml, &bundle()).unwrap().is_empty());
    }

    #[test]
    fn unqualified_port_is_rejected() {
        let yaml = hardened_service("web", "    ports:\n      - \"4101:4000\"\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.1-non-loopback-port"]);
    }

    #[test]
    fn bare_container_port_number_is_rejected() {
        let yaml = hardened_service("web", "    ports:\n      - 4000\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.1-non-loopback-port"]);
    }

    #[test]
    fn privileged_true_is_rejected() {
        let yaml = hardened_service("web", "    privileged: true\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.2-privileged"]);
    }

    #[test]
    fn network_mode_host_is_rejected() {
        let yaml = hardened_service("web", "    network_mode: host\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.2-host-namespace"]);
    }

    #[test]
    fn docker_socket_bind_mount_is_rejected_even_if_relative_looking() {
        let yaml = hardened_service("web", "    volumes:\n      - /var/run/docker.sock:/var/run/docker.sock\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.3-docker-socket-mount"]);
    }

    #[test]
    fn bundle_relative_bind_mount_is_allowed() {
        let yaml = hardened_service("web", "    volumes:\n      - ./config.yaml:/app/config.yaml\n");
        assert!(scan_compose(&yaml, &bundle()).unwrap().is_empty());
    }

    #[test]
    fn path_traversal_escaping_the_bundle_is_rejected() {
        let yaml = hardened_service("web", "    volumes:\n      - ../../etc:/etc\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.3-host-path-escapes-bundle"]);
    }

    #[test]
    fn absolute_host_path_outside_bundle_is_rejected() {
        let yaml = hardened_service("web", "    volumes:\n      - /home/becke/git/litellm-proxy/.env:/app/.env\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.3-host-path-escapes-bundle"]);
    }

    #[test]
    fn named_volume_is_always_allowed() {
        let yaml = hardened_service("db", "    volumes:\n      - pgdata:/var/lib/postgresql/data\n");
        assert!(scan_compose(&yaml, &bundle()).unwrap().is_empty());
    }

    // #14: the four-row bypass table from the report, reproduced as regression tests.

    #[test]
    fn env_var_volume_source_with_a_default_is_checked_against_that_default() {
        // Compose expands `${VAR:-default}` to `default` whenever VAR is unset -- this is the
        // concrete bypass the real webconference compose already hit, just with `/etc` standing
        // in for a real cert dir default.
        let yaml = hardened_service("web", "    volumes:\n      - \"${EVIL_PATH:-/etc}:/host-etc:ro\"\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        // Even a default that points INSIDE the bundle is refused: the environment overrides it.
        assert_eq!(rules(&v), vec!["F.0-interpolation-in-security-key"], "{v:?}");
        assert!(v[0].detail.contains("volumes"), "the message names the key: {v:?}");
        assert_eq!(v[0].service, "web");
    }

    #[test]
    fn env_var_volume_source_with_no_default_fails_closed_instead_of_passing_as_a_named_volume() {
        let yaml = hardened_service("web", "    volumes:\n      - \"${EVIL_PATH}:/host-etc:ro\"\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.0-interpolation-in-security-key"], "{v:?}");
    }

    #[test]
    fn env_var_volume_source_with_a_required_message_fails_closed_not_treated_as_a_default() {
        // The real bypass: `${WEBCONFERENCE_CERT_DIR:?...}` from CADS-webconference-demo's own
        // compose file. `:?msg` is "required, error if unset" -- msg is not a fallback path.
        let yaml = hardened_service("web", "    volumes:\n      - \"${WEBCONFERENCE_CERT_DIR:?set WEBCONFERENCE_CERT_DIR}:/certs:ro\"\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.0-interpolation-in-security-key"], "{v:?}");
    }

    #[test]
    fn tilde_volume_source_fails_closed_instead_of_passing_as_a_named_volume() {
        let yaml = hardened_service("web", "    volumes:\n      - \"~/.ssh:/host-ssh:ro\"\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.3-volume-unresolvable-tilde"], "{v:?}");
    }

    #[test]
    fn bundle_relative_build_context_mapping_form_with_network_none_is_allowed() {
        let yaml = hardened_build_service("heartbeat", "./heartbeat-proxy", "");
        assert!(scan_compose(&yaml, &bundle()).unwrap().is_empty());
    }

    #[test]
    fn build_context_escaping_the_bundle_via_relative_traversal_is_rejected() {
        let yaml = hardened_build_service("evil", "../../../etc", "");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.3-build-context-escapes-bundle"]);
    }

    #[test]
    fn build_context_escaping_the_bundle_via_mapping_form_is_rejected() {
        let yaml = hardened_build_service("evil", "/home/becke/git/litellm-proxy", "");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.3-build-context-escapes-bundle"]);
    }

    #[test]
    fn remote_build_context_is_rejected_outright() {
        let yaml = hardened_build_service("evil", "https://example.com/some/repo.git", "");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.3-build-context-not-local"]);
    }

    #[test]
    fn env_file_absolute_host_path_outside_bundle_is_rejected() {
        let yaml = hardened_service("web", "    env_file:\n      - /home/becke/git/litellm-proxy/.env\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.3-env-file-escapes-bundle"]);
    }

    #[test]
    fn env_file_short_string_form_escaping_the_bundle_is_rejected() {
        let yaml = hardened_service("web", "    env_file: ../../etc/some.env\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.3-env-file-escapes-bundle"]);
    }

    #[test]
    fn env_file_long_mapping_form_escaping_the_bundle_is_rejected() {
        let yaml = hardened_service("web", "    env_file:\n      - path: /etc/passwd\n        required: true\n");
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.3-env-file-escapes-bundle"]);
    }

    #[test]
    fn env_file_bundle_relative_is_allowed() {
        let yaml = hardened_service("web", "    env_file:\n      - ./config/.env\n");
        assert!(scan_compose(&yaml, &bundle()).unwrap().is_empty());
    }

    // -- scimbe/ct-agent#183 phase 1: F.8 build network, F.15 digest pinning, F.16 hardening ----

    /// The positive case: a fully hardened multi-service stack (digest-pinned images, a
    /// bundle-built sidecar with `network: none`, every F.16 key on every service) passes clean.
    #[test]
    fn a_fully_hardened_multi_service_stack_passes() {
        let yaml = format!(
            r#"
services:
  litellm:
    image: ghcr.io/berriai/litellm:main-latest@sha256:{DIGEST}
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    pids_limit: 128
    mem_limit: 1g
    ports:
      - "127.0.0.1:4103:4000"
    volumes:
      - ./config.yaml:/app/config.yaml
  db:
    image: postgres@sha256:{DIGEST}
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    pids_limit: 64
    deploy:
      resources:
        limits:
          memory: 512M
    volumes:
      - pgdata:/var/lib/postgresql/data
  heartbeat:
    build:
      context: ./heartbeat-proxy
      network: none
    read_only: true
    cap_drop: [ALL]
    security_opt: ["no-new-privileges:true"]
    pids_limit: 32
    mem_limit: 128m
    ports:
      - "127.0.0.1:4101:8080"
"#
        );
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert!(v.is_empty(), "{v:?}");
    }

    /// The shipped proof stack (`manifests/litellm-proof/`, the bundle the end-to-end installer
    /// proof runs) must pass the strict scan exactly as committed. Scanned from the source tree
    /// rather than a copy so a hardening regression in the manifest fails here, not at install.
    #[test]
    fn shipped_litellm_proof_manifest_passes_the_strict_scan() {
        let bundle_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../manifests/litellm-proof");
        let compose_path = bundle_dir.join("docker-compose.yml");
        let yaml = std::fs::read_to_string(&compose_path)
            .unwrap_or_else(|e| panic!("cannot read {}: {e}", compose_path.display()));
        let v = scan_compose_with(GuardrailPolicy { require_image_digest: true }, &yaml, &bundle_dir).unwrap();
        assert!(
            v.is_empty(),
            "{} must pass the strict scan but reported {} violation(s): {v:#?}",
            compose_path.display(),
            v.len()
        );
    }

    #[test]
    fn build_short_string_form_is_rejected_because_it_cannot_declare_network_none() {
        let yaml = "services:\n  heartbeat:\n    build: ./heartbeat-proxy\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 256m\n";
        let v = scan_compose(yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.8-build-network-not-none"], "{v:?}");
    }

    #[test]
    fn build_mapping_form_without_network_none_is_rejected() {
        let yaml = "services:\n  heartbeat:\n    build:\n      context: ./heartbeat-proxy\n      network: host\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 256m\n";
        let v = scan_compose(yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.8-build-network-not-none"], "{v:?}");
        assert!(v[0].detail.contains("network: host"), "{}", v[0].detail);
    }

    #[test]
    fn a_tag_only_image_is_rejected_as_not_digest_pinned() {
        let yaml = "services:\n  web:\n    image: ghcr.io/berriai/litellm:main-latest\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 256m\n";
        let v = scan_compose(yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.15-image-not-digest-pinned"], "{v:?}");
    }

    #[test]
    fn a_malformed_digest_is_rejected() {
        let yaml = "services:\n  web:\n    image: app@sha256:deadbeef\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 256m\n";
        let v = scan_compose(yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.15-image-not-digest-pinned"], "{v:?}");
    }

    #[test]
    fn the_digest_rule_can_be_softened_per_call_but_is_strict_by_default() {
        let yaml = "services:\n  web:\n    image: ghcr.io/berriai/litellm:main-latest\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 256m\n";
        assert_eq!(GuardrailPolicy::default(), GuardrailPolicy { require_image_digest: true });
        let lenient = scan_compose_with(GuardrailPolicy { require_image_digest: false }, yaml, &bundle()).unwrap();
        assert!(lenient.is_empty(), "{lenient:?}");
        let strict = scan_compose(yaml, &bundle()).unwrap();
        assert_eq!(rules(&strict), vec!["F.15-image-not-digest-pinned"]);
    }

    #[test]
    fn missing_read_only_is_rejected() {
        let yaml = format!(
            "services:\n  web:\n    image: app@sha256:{DIGEST}\n    read_only: false\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 256m\n"
        );
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.16-missing-read-only"], "{v:?}");
    }

    #[test]
    fn missing_cap_drop_all_is_rejected() {
        let yaml = format!(
            "services:\n  web:\n    image: app@sha256:{DIGEST}\n    read_only: true\n    cap_drop: [NET_RAW]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 256m\n"
        );
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.16-missing-cap-drop-all"], "{v:?}");
    }

    #[test]
    fn missing_no_new_privileges_is_rejected() {
        let yaml = format!(
            "services:\n  web:\n    image: app@sha256:{DIGEST}\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"apparmor:docker-default\"]\n    pids_limit: 64\n    mem_limit: 256m\n"
        );
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.16-missing-no-new-privileges"], "{v:?}");
    }

    #[test]
    fn missing_pids_limit_is_rejected() {
        let yaml = format!(
            "services:\n  web:\n    image: app@sha256:{DIGEST}\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    mem_limit: 256m\n"
        );
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.16-missing-pids-limit"], "{v:?}");
    }

    #[test]
    fn missing_mem_limit_is_rejected_unless_deploy_limits_declare_memory() {
        let yaml = format!(
            "services:\n  web:\n    image: app@sha256:{DIGEST}\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n"
        );
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert_eq!(rules(&v), vec!["F.16-missing-mem-limit"], "{v:?}");

        let via_deploy = format!(
            "services:\n  web:\n    image: app@sha256:{DIGEST}\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    deploy:\n      resources:\n        limits:\n          memory: 256M\n"
        );
        assert!(scan_compose(&via_deploy, &bundle()).unwrap().is_empty());
    }

    #[test]
    fn a_bare_minimal_service_reports_every_missing_hardening_key_by_name() {
        // The pre-#183 "clean" shape: loopback port, nothing else. Every new rule fires, each with
        // its own name, so an operator upgrading an old bundle gets the full list at once.
        let yaml = "services:\n  web:\n    image: ghcr.io/berriai/litellm:main-latest\n    ports:\n      - \"127.0.0.1:4101:8080\"\n";
        let v = scan_compose(yaml, &bundle()).unwrap();
        assert_eq!(
            rules(&v),
            vec![
                "F.15-image-not-digest-pinned",
                "F.16-missing-read-only",
                "F.16-missing-cap-drop-all",
                "F.16-missing-no-new-privileges",
                "F.16-missing-pids-limit",
                "F.16-missing-mem-limit",
            ],
            "{v:?}"
        );
    }

    // -- deny-by-default: the scan must see the document Compose runs (F1-F3) ---------------------

    fn assert_rejected(yaml: &str, rule: &str) -> Vec<Violation> {
        let v = scan_compose(yaml, &bundle()).unwrap_or_default();
        assert!(v.iter().any(|x| x.rule == rule), "expected {rule}, got {v:?}");
        v
    }

    /// F1: Compose applies `<<`, serde_yaml leaves it as a plain key, so the scan used to see a
    /// harmless service while Compose started a privileged one with the host root mounted.
    #[test]
    fn a_yaml_merge_key_cannot_smuggle_flags_past_the_scan() {
        let yaml = format!(
            "x-evil: &evil\n  privileged: true\n  network_mode: host\n  volumes: [\"/:/host\"]\nservices:\n  web:\n    <<: *evil\n    image: example.invalid/app@sha256:{DIGEST}\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 256m\n"
        );
        let v = scan_compose(&yaml, &bundle()).unwrap();
        assert!(v.iter().any(|x| x.rule == "F.0-yaml-merge-key" && x.service == "web"), "{v:?}");
        // also nested, and quoted
        let nested = hardened_build_service("web", "./app", "").replace("      network: none\n", "      network: none\n      \"<<\": {}\n");
        assert_rejected(&nested, "F.0-yaml-merge-key");
    }

    /// F2: `${X:-host}` is resolved by Compose from the environment; the scan compared the raw string.
    #[test]
    fn interpolation_in_security_relevant_keys_is_rejected_whatever_the_default() {
        for extra in [
            "    network_mode: ${X:-host}\n",
            "    pid: ${P:-host}\n",
            "    ipc: ${P:-host}\n",
            "    privileged: ${P:-true}\n",
            "    cap_add: [\"${C:-SYS_ADMIN}\"]\n",
            "    ports: [\"${H:-0.0.0.0}:80:80\"]\n",
            "    env_file: ${F:-./a.env}\n",
        ] {
            let v = scan_compose(&hardened_service("web", extra), &bundle()).unwrap();
            assert!(
                v.iter().any(|x| x.rule == "F.0-interpolation-in-security-key" && x.service == "web"),
                "{extra}: {v:?}"
            );
        }
        let img = "services:\n  web:\n    image: ${IMG:-evil}@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef\n";
        assert_rejected(img, "F.0-interpolation-in-security-key");
    }

    /// Interpolation stays usable where it only shapes what runs inside the confined container.
    #[test]
    fn interpolation_is_still_allowed_in_command_environment_and_healthcheck() {
        let extra = "    command: [\"run\", \"--pw\", \"${PW}\"]\n    environment:\n      - TOKEN=${TOKEN:-x}\n    healthcheck:\n      test: [\"CMD\", \"check\", \"${PW}\"]\n";
        assert!(scan_compose(&hardened_service("web", extra), &bundle()).unwrap().is_empty());
    }

    /// F3: constructs the scan used to ignore entirely.
    #[test]
    fn unknown_service_keys_are_rejected_by_name() {
        for (key, line) in [
            ("devices", "    devices: [\"/dev/mem:/dev/mem\"]\n"),
            ("volumes_from", "    volumes_from: [other]\n"),
            ("extends", "    extends:\n      file: other.yml\n      service: a\n"),
            ("uts", "    uts: host\n"),
            ("cgroup", "    cgroup: host\n"),
            ("cgroup_parent", "    cgroup_parent: x\n"),
            ("sysctls", "    sysctls: {net.ipv4.ip_forward: 1}\n"),
            ("container_name", "    container_name: x\n"),
            ("group_add", "    group_add: [docker]\n"),
            ("gpus", "    gpus: all\n"),
            ("some_future_key", "    some_future_key: 1\n"),
        ] {
            let v = scan_compose(&hardened_service("web", line), &bundle()).unwrap();
            assert!(
                v.iter().any(|x| x.rule == "F.0-service-key-not-allowed" && x.service == "web" && x.detail.contains(key)),
                "{key}: {v:?}"
            );
        }
    }

    #[test]
    fn namespace_joins_and_unsupported_security_opts_are_rejected() {
        for extra in ["    network_mode: \"container:other\"\n", "    network_mode: \"service:other\"\n", "    pid: \"container:x\"\n", "    ipc: \"service:x\"\n"] {
            assert_rejected(&hardened_service("web", extra), "F.2-namespace-unsupported");
        }
        let yaml = hardened_service("web", "    privileged: \"yes\"\n");
        assert_rejected(&yaml, "F.2-privileged");
        let yaml = hardened_service("web", "    cap_add: ALL\n");
        assert_rejected(&yaml, "F.2-cap-add");
        let yaml = hardened_service("web", "").replace("[\"no-new-privileges:true\"]", "[\"no-new-privileges:true\", \"label=disable\"]");
        assert_rejected(&yaml, "F.2-security-opt-unsupported");
        // a duplicate key is a parse error, not a way to hide the first one
        assert!(scan_compose(&hardened_service("web", "    read_only: false\n"), &bundle()).is_err());
        // explicit safe values still pass
        assert!(scan_compose(&hardened_service("web", "    privileged: false\n    network_mode: none\n    ipc: private\n"), &bundle()).unwrap().is_empty());
    }

    #[test]
    fn scalar_where_a_list_is_expected_does_not_skip_the_rule() {
        assert_rejected(&hardened_service("web", "    ports: \"4101:4000\"\n"), "F.0-unrecognized-shape");
        assert_rejected(&hardened_service("web", "    volumes: \"/:/host\"\n"), "F.0-unrecognized-shape");
    }

    #[test]
    fn top_level_constructs_that_reach_the_host_are_rejected() {
        let base = hardened_service("web", "");
        for (add, rule) in [
            ("include:\n  - other.yml\n", "F.0-top-level-key-not-allowed"),
            ("x-anything: 1\n", "F.0-top-level-key-not-allowed"),
            ("secrets:\n  s:\n    file: /etc/shadow\n", "F.3-secret-file-escapes-bundle"),
            ("secrets:\n  s:\n    file: ../../x\n", "F.3-secret-file-escapes-bundle"),
            ("secrets:\n  s:\n    environment: HOME\n", "F.3-secret-source-not-allowed"),
            ("configs:\n  c:\n    file: /etc/passwd\n", "F.3-config-file-escapes-bundle"),
            ("configs:\n  c:\n    external: true\n", "F.3-secret-source-not-allowed"),
            ("volumes:\n  v:\n    driver: local\n    driver_opts:\n      type: none\n      o: bind\n      device: /\n", "F.3-volume-driver-opts"),
            ("volumes:\n  v:\n    external: true\n", "F.3-external-volume"),
            ("networks:\n  n:\n    external: true\n    name: host\n", "F.4-external-network"),
            ("networks:\n  n:\n    driver: macvlan\n", "F.4-network-key-not-allowed"),
        ] {
            let yaml = format!("{base}{add}");
            let v = scan_compose(&yaml, &bundle()).unwrap();
            assert!(v.iter().any(|x| x.rule == rule && x.service == "<top-level>"), "{add}: {v:?}");
        }
        // harmless forms still pass
        let ok = format!("{base}volumes:\n  v:\nnetworks:\n  n:\n    driver: bridge\nsecrets:\n  s:\n    file: ./s.txt\nconfigs:\n  c:\n    content: hi\n");
        assert!(scan_compose(&ok, &bundle()).unwrap().is_empty(), "{:?}", scan_compose(&ok, &bundle()));
    }

    #[test]
    fn build_keys_that_leave_the_bundle_are_rejected() {
        for extra in [
            "      additional_contexts:\n        x: /etc\n",
            "      dockerfile: ../../Dockerfile\n",
            "      dockerfile: /etc/Dockerfile\n",
            "      entitlements: [network.host]\n",
            "      ssh: [default]\n",
        ] {
            let yaml = hardened_build_service("web", "./app", "").replace("      network: none\n", &format!("      network: none\n{extra}"));
            let v = scan_compose(&yaml, &bundle()).unwrap();
            assert!(v.iter().any(|x| x.rule.starts_with("F.3-build-")), "{extra}: {v:?}");
        }
        let ok = hardened_build_service("web", "./app", "").replace("      network: none\n", "      network: none\n      dockerfile: docker/Dockerfile\n      args:\n        - A=1\n");
        assert!(scan_compose(&ok, &bundle()).unwrap().is_empty());
    }

    #[test]
    fn long_syntax_volumes_and_deploy_devices_are_checked() {
        assert_rejected(&hardened_service("web", "    volumes:\n      - type: bind\n        source: /\n        target: /host\n"), "F.3-host-path-escapes-bundle");
        assert_rejected(&hardened_service("web", "    volumes:\n      - type: volume\n        source: /etc\n        target: /host\n"), "F.3-host-path-escapes-bundle");
        assert_rejected(&hardened_service("web", "    volumes:\n      - type: npipe\n        source: x\n        target: /y\n"), "F.3-volume-unrecognized");
        assert_rejected(&hardened_service("web", "    volumes:\n      - source: /\n        target: /host\n"), "F.3-volume-unrecognized");
        assert_rejected(
            &hardened_service("web", "    deploy:\n      resources:\n        reservations:\n          devices:\n            - driver: nvidia\n"),
            "F.0-deploy-key-not-allowed",
        );
    }

    #[test]
    fn tags_and_non_string_keys_are_rejected() {
        assert_rejected(&hardened_service("web", "    ports: !reset []\n"), "F.0-yaml-tag");
        assert_rejected(&hardened_service("web", "    labels:\n      1: x\n"), "F.0-non-string-key");
    }

    #[test]
    fn a_zero_memory_limit_is_not_a_bound() {
        let yaml = format!(
            "services:\n  web:\n    image: app@sha256:{DIGEST}\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 0\n"
        );
        assert_rejected(&yaml, "F.16-missing-mem-limit");
    }

    /// The allowlist must not break what the repo itself ships: every compose file under the
    /// source tree that is a bundle (not the operator's own deploy file) passes the strict scan.
    #[test]
    fn every_bundle_compose_in_the_repo_passes() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../manifests");
        let mut seen = 0;
        for entry in std::fs::read_dir(&root).unwrap().flatten() {
            let dir = entry.path();
            for name in ["docker-compose.yml", "compose.yml", "compose.yaml", "docker-compose.yaml"] {
                if let Ok(yaml) = std::fs::read_to_string(dir.join(name)) {
                    seen += 1;
                    let v = scan_compose(&yaml, &dir).unwrap();
                    assert!(v.is_empty(), "{}: {v:?}", dir.join(name).display());
                }
            }
        }
        assert!(seen >= 1);
    }
}
