//! Fetch a manifest + its bundle, verify content hash, unpack with path-traversal protection.
//!
//! F.6 (bundle-swap): the `sha256` check below is mandatory and blocking, using a constant-time
//! compare (`subtle`) -- good crypto hygiene even though a hash mismatch isn't secret-dependent
//! here, consistent with this codebase's general discipline of not hand-rolling comparisons where
//! a vetted constant-time primitive exists.
//!
//! F.7 (tar-slip): every archive entry's path is checked to resolve INSIDE the destination
//! directory BEFORE anything is written -- an entry like `../../etc/cron.d/x` is rejected, not
//! silently written outside the scratch dir.

use manifest_core::ServiceManifest;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::Path;
use std::time::Duration;
use subtle::ConstantTimeEq;

/// F.12: the URL an operator names in `CT_MANIFEST_URL` is trusted to be the RIGHT manifest/
/// bundle, but the BYTES returned from it are not -- those come from whatever the publisher's
/// server actually sends, which is a separate trust boundary (see F.5/F.6, which authenticate
/// content but never bounded its size). Without a cap, `fetch_bytes` buffers an arbitrarily large
/// response fully into memory (`resp.bytes()`) before any signature/hash check ever runs -- a
/// malicious, compromised, or merely misconfigured publisher endpoint (e.g. serving a directory
/// listing instead of the bundle) can exhaust memory on the operator's own machine with a single
/// `activate` call. Distinct from the documented "bundle decompression resource exhaustion"
/// residual risk in `docs/security-model.md` (a zip-bomb shape: small compressed, huge
/// decompressed) -- this caps the RAW fetch itself, before decompression ever begins, and applies
/// equally to the (much smaller) manifest JSON fetch, not just bundles.
const MAX_FETCH_BYTES: u64 = 64 * 1024 * 1024; // 64 MiB: generous for a compose bundle (F.3 already bans non-local build contexts, so bundles are config/scripts, not large binaries), tiny for a manifest.

/// F.13, found alongside F.12: a byte cap alone does not stop a slow-loris-style publisher
/// endpoint (malicious or merely broken) from trickling bytes -- or none at all -- forever,
/// hanging `ct-agent manifest activate` indefinitely with no feedback. `reqwest::blocking::get`
/// has NO default timeout. Mirrors ct-agent's own established convention for one-shot HTTP calls
/// (`acme_client.rs`'s `Client::builder().timeout(Duration::from_secs(30))`); 60s here is more
/// generous since a bundle can legitimately be up to `MAX_FETCH_BYTES`, larger than a typical ACME
/// API response. `reqwest`'s blocking-client timeout covers the WHOLE request lifecycle --
/// connect, redirects, and reading the body -- not just the initial connection.
const FETCH_TIMEOUT: Duration = Duration::from_secs(60);

pub fn fetch_manifest(location: &str) -> Result<ServiceManifest, String> {
    fetch_manifest_with_unknown_fields(location).map(|(m, _)| m)
}

/// [`fetch_manifest`] plus the keys of the manifest's JSON this build does not read
/// ([`manifest_core::unknown_manifest_fields`], ADR-0006 pattern 3). The manifest is parsed from
/// the bytes exactly as before (a duplicate key stays an error); the JSON value is read a second
/// time only to name the unknown keys.
pub fn fetch_manifest_with_unknown_fields(location: &str) -> Result<(ServiceManifest, Vec<String>), String> {
    let bytes = fetch_bytes(location)?;
    let manifest: ServiceManifest =
        serde_json::from_slice(&bytes).map_err(|e| format!("manifest at {location} is not valid JSON: {e}"))?;
    let unknown = serde_json::from_slice::<serde_json::Value>(&bytes)
        .map(|v| manifest_core::unknown_manifest_fields(&v))
        .unwrap_or_default();
    Ok((manifest, unknown))
}

pub fn fetch_bundle(url: &str) -> Result<Vec<u8>, String> {
    fetch_bytes(url)
}

/// Same HTTPS-only / size-capped (F.12) / timeout-bounded (F.13) discipline as
/// [`fetch_manifest`]/[`fetch_bundle`], generalized for any small signed JSON document a caller
/// outside this crate needs to fetch the same safe way (e.g. `ct-agent harness run`'s
/// `SignedTask`) -- exposed rather than duplicated a third time.
pub fn fetch_bytes(location: &str) -> Result<Vec<u8>, String> {
    if location.starts_with("https://") || location.starts_with("http://") {
        https_get(location, false)
    } else {
        std::fs::read(location).map_err(|e| format!("read {location}: {e}"))
    }
}

/// Operator-supplied variable: set to `1` to let manifest-supplied `https://` locations resolve to
/// private, loopback or link-local addresses (an internal registry or bundle host).
pub const ALLOW_PRIVATE_FETCH_ENV: &str = "CT_MANIFEST_ALLOW_PRIVATE_FETCH";

/// [`fetch_bundle`] for a location that came out of a signed manifest (`bundle.url`): see
/// [`fetch_bytes_untrusted`].
pub fn fetch_bundle_untrusted(url: &str, local_root: Option<&Path>) -> Result<Vec<u8>, String> {
    fetch_bytes_untrusted(url, local_root)
}

/// Fetch a location the PUBLISHER chose (a manifest's `bundle.url`, a composition's
/// `registry_url`) -- as opposed to [`fetch_bytes`], whose location the operator typed.
///
/// * `https://` only, and the host must resolve to public addresses only (no loopback, private,
///   link-local, CGNAT or unique-local range): a signed manifest must not make the agent probe
///   internal services. The check is pinned to the addresses it saw (no DNS rebinding between
///   check and connect) and re-applied to every redirect hop. [`ALLOW_PRIVATE_FETCH_ENV`]`=1`
///   lifts the address check for deployments that really host bundles internally.
/// * a plain path is read only when `local_root` is given and the path resolves inside it
///   (symlinks resolved); every refusal reads the same, so it is no existence oracle for files
///   outside `local_root`.
pub fn fetch_bytes_untrusted(location: &str, local_root: Option<&Path>) -> Result<Vec<u8>, String> {
    if location.starts_with("https://") || location.starts_with("http://") {
        return https_get(location, true);
    }
    let refusal = || {
        format!(
            "{location}: a manifest-supplied location must be an https:// URL (a local path is accepted only inside \
             the directory the operator loaded the manifest from)"
        )
    };
    let root = local_root.ok_or_else(refusal)?;
    let root = std::fs::canonicalize(root).map_err(|_| refusal())?;
    let wanted = Path::new(location);
    let candidate = if wanted.is_absolute() { wanted.to_path_buf() } else { root.join(wanted) };
    let canon = std::fs::canonicalize(&candidate).map_err(|_| refusal())?;
    if !canon.starts_with(&root) || !canon.is_file() {
        return Err(refusal());
    }
    let file = std::fs::File::open(&canon).map_err(|_| refusal())?;
    read_bounded(file, None, MAX_FETCH_BYTES, location)
}

fn https_get(location: &str, untrusted: bool) -> Result<Vec<u8>, String> {
    if location.starts_with("http://") {
        return Err(format!(
            "{location}: plain HTTP is refused -- manifest/bundle fetches must be HTTPS (the signature \
             protects the payload's integrity, but a plaintext transport still leaks which manifest/bundle \
             an operator is activating, and is trivially tamperable in transit before the hash check ever runs)"
        ));
    }
    let allow_private = untrusted && private_fetch_allowed(&|n| std::env::var(n).ok());
    let check_addresses = untrusted && !allow_private;
    let mut builder = reqwest::blocking::Client::builder().timeout(FETCH_TIMEOUT).redirect(reqwest::redirect::Policy::custom(
        move |attempt| {
            let verdict = redirect_allowed(attempt.url(), attempt.previous().len())
                .and_then(|()| if check_addresses { resolve_public(attempt.url()).map(|_| ()) } else { Ok(()) });
            match verdict {
                Ok(()) => attempt.follow(),
                Err(reason) => attempt.error(reason),
            }
        },
    ));
    if check_addresses {
        let url = reqwest::Url::parse(location).map_err(|e| format!("{location}: {e}"))?;
        let addrs = resolve_public(&url).map_err(|e| format!("{location}: {e}"))?;
        if let Some(domain) = url.domain() {
            builder = builder.resolve_to_addrs(domain, &addrs);
        }
    }
    let client = builder.build().map_err(|e| format!("build HTTP client for {location}: {e}"))?;
    let resp = client.get(location).send().map_err(|e| format!("fetch {location}: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("fetch {location}: HTTP {}", resp.status()));
    }
    let declared_len = resp.content_length();
    read_bounded(resp, declared_len, MAX_FETCH_BYTES, location)
}

fn private_fetch_allowed(lookup: &dyn Fn(&str) -> Option<String>) -> bool {
    lookup(ALLOW_PRIVATE_FETCH_ENV).map(|v| v.trim() == "1").unwrap_or(false)
}

/// Resolve the URL's host and require EVERY address to be public.
fn resolve_public(url: &reqwest::Url) -> Result<Vec<std::net::SocketAddr>, String> {
    use std::net::{SocketAddr, ToSocketAddrs};
    let port = url.port_or_known_default().unwrap_or(443);
    let host = url.host_str().ok_or_else(|| "URL has no host".to_string())?;
    let bare = host.trim_start_matches('[').trim_end_matches(']');
    let addrs: Vec<SocketAddr> = match bare.parse::<std::net::IpAddr>() {
        Ok(ip) => vec![SocketAddr::new(ip, port)],
        Err(_) => (bare, port).to_socket_addrs().map_err(|e| format!("cannot resolve {bare}: {e}"))?.collect(),
    };
    if addrs.is_empty() {
        return Err("host resolves to no address".to_string());
    }
    if let Some(bad) = addrs.iter().find(|a| !ip_is_public(a.ip())) {
        return Err(format!(
            "refusing non-public address {} (a manifest-supplied location may not point at private, loopback or \
             link-local hosts; operators can allow it with {ALLOW_PRIVATE_FETCH_ENV}=1)",
            bad.ip()
        ));
    }
    Ok(addrs)
}

fn ip_is_public(ip: std::net::IpAddr) -> bool {
    use std::net::IpAddr;
    match ip {
        IpAddr::V4(v4) => {
            let o = v4.octets();
            !(v4.is_loopback()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_unspecified()
                || v4.is_broadcast()
                || v4.is_multicast()
                || o[0] == 0
                || (o[0] == 100 && (o[1] & 0xC0) == 64) // 100.64.0.0/10 carrier-grade NAT
                || (o[0] == 192 && o[1] == 0 && o[2] == 0) // 192.0.0.0/24
                || (o[0] == 198 && (o[1] & 0xFE) == 18)) // 198.18.0.0/15 benchmarking
        }
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return ip_is_public(IpAddr::V4(v4));
            }
            let s = v6.segments();
            !(v6.is_loopback() || v6.is_unspecified() || v6.is_multicast() || (s[0] & 0xfe00) == 0xfc00 || (s[0] & 0xffc0) == 0xfe80)
        }
    }
}

/// Redirect hops a fetch may follow (reqwest's own default).
const MAX_REDIRECTS: usize = 10;

/// A redirect may only lead to another `https://` URL: the initial URL is checked to be HTTPS,
/// and a server must not be able to move the download to plaintext afterwards.
fn redirect_allowed(next: &reqwest::Url, hops_so_far: usize) -> Result<(), String> {
    if next.scheme() != "https" {
        return Err(format!("refusing redirect to non-HTTPS URL {next}"));
    }
    if hops_so_far >= MAX_REDIRECTS {
        return Err("too many redirects".to_string());
    }
    Ok(())
}

/// F.12's actual cap logic, decoupled from `reqwest` so it's directly testable against a plain
/// in-memory reader: a declared length over `max` is refused outright without reading a single
/// byte, but a missing or LYING declared length must not bypass the cap either, so the read
/// itself is also bounded (`take`, one byte past `max` so an exactly-at-the-cap body is not
/// mistaken for an oversized one).
fn read_bounded(reader: impl Read, declared_len: Option<u64>, max: u64, location: &str) -> Result<Vec<u8>, String> {
    if let Some(len) = declared_len {
        if len > max {
            return Err(format!(
                "fetch {location}: response declares {len} bytes, refusing anything over the {max}-byte cap"
            ));
        }
    }
    let mut buf = Vec::new();
    reader
        .take(max + 1)
        .read_to_end(&mut buf)
        .map_err(|e| format!("fetch {location}: {e}"))?;
    if buf.len() as u64 > max {
        return Err(format!("fetch {location}: response exceeded the {max}-byte cap, refusing"));
    }
    Ok(buf)
}

/// Constant-time sha256 comparison -- true iff `bytes` hashes to exactly `expected`.
pub fn verify_sha256(bytes: &[u8], expected: &[u8; 32]) -> bool {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let actual: [u8; 32] = hasher.finalize().into();
    actual.ct_eq(expected).into()
}

/// Unpack a gzipped tarball into `dest`, refusing any entry whose path would resolve outside
/// `dest` (absolute paths and `..` components are rejected before writing, not after -- see the
/// module doc's F.7 note). `dest` must already exist and be empty.
pub fn unpack_tar_gz_safely(bytes: &[u8], dest: &Path) -> Result<(), String> {
    unpack_tar_gz_safely_capped(bytes, dest, MAX_UNPACKED_BYTES)
}

/// Cap on the TOTAL size of everything unpacked from one bundle (a gzip bomb is a few KiB that
/// inflates to gigabytes; `MAX_FETCH_BYTES` only bounds the compressed download).
pub const MAX_UNPACKED_BYTES: u64 = 256 * 1024 * 1024;

fn unpack_tar_gz_safely_capped(bytes: &[u8], dest: &Path, max_total: u64) -> Result<(), String> {
    let mut total: u64 = 0;
    let decoder = flate2::read::GzDecoder::new(bytes);
    let mut archive = tar::Archive::new(decoder);
    let entries = archive.entries().map_err(|e| format!("bad tar archive: {e}"))?;
    for entry in entries {
        let mut entry = entry.map_err(|e| format!("bad tar entry: {e}"))?;
        let path = entry.path().map_err(|e| format!("bad tar entry path: {e}"))?.into_owned();

        // Not `is_absolute()`: on Windows `/etc/x` and `C:x` are not absolute, yet leave the directory.
        if !path.components().all(|c| matches!(c, std::path::Component::Normal(_) | std::path::Component::CurDir)) {
            return Err(format!(
                "bundle contains a path-traversal entry ({}), refusing to unpack any of it",
                path.display()
            ));
        }
        let target = dest.join(&path);
        if !target.starts_with(dest) {
            return Err(format!(
                "bundle entry {} resolves outside the unpack directory, refusing to unpack any of it",
                path.display()
            ));
        }

        let kind = entry.header().entry_type();
        if kind.is_symlink() || kind.is_hard_link() {
            // A link's TARGET isn't covered by the path check above (which only validates the
            // link's own name) -- rather than also validating link targets, refuse the whole
            // bundle outright. Phase 1's bundles (a compose file, a config, a verify script, a
            // small build context) never legitimately need a link.
            return Err(format!(
                "bundle contains a symlink/hardlink entry ({}), refusing to unpack any of it",
                path.display()
            ));
        }
        if kind.is_dir() {
            std::fs::create_dir_all(&target).map_err(|e| format!("mkdir {}: {e}", target.display()))?;
            continue;
        }
        if !kind.is_file() {
            return Err(format!(
                "bundle contains an unsupported entry type ({:?}) at {}, refusing to unpack any of it",
                kind,
                path.display()
            ));
        }

        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("mkdir {}: {e}", parent.display()))?;
        }
        // Read fully rather than `entry.unpack()` -- keeps us in control of the write path
        // instead of trusting the `tar` crate's own unpack, which historically has had its own
        // traversal CVEs; our own path check above is the enforced guarantee either way.
        let remaining = max_total.saturating_sub(total);
        let mut buf = Vec::new();
        // One byte past the remaining budget, so exceeding it is detected without reading the
        // rest of an arbitrarily large entry.
        (&mut entry)
            .take(remaining + 1)
            .read_to_end(&mut buf)
            .map_err(|e| format!("read tar entry {}: {e}", path.display()))?;
        total += buf.len() as u64;
        if total > max_total {
            return Err(format!(
                "bundle unpacks to more than {max_total} bytes (at {}), refusing to unpack any more of it",
                path.display()
            ));
        }
        std::fs::write(&target, &buf).map_err(|e| format!("write {}: {e}", target.display()))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn sha256_matches_and_mismatches() {
        let bytes = b"hello world";
        let mut hasher = Sha256::new();
        hasher.update(bytes);
        let good: [u8; 32] = hasher.finalize().into();
        assert!(verify_sha256(bytes, &good));
        assert!(!verify_sha256(bytes, &[0u8; 32]));
    }

    fn make_tar_gz(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut tar_bytes = Vec::new();
        {
            let mut builder = tar::Builder::new(&mut tar_bytes);
            for (name, content) in entries {
                let mut header = tar::Header::new_gnu();
                header.set_size(content.len() as u64);
                header.set_mode(0o644);
                // `Builder::append_data`/`Header::set_path` refuse to construct an absolute or
                // `..`-containing path -- exactly the malicious inputs these tests need to
                // fabricate, since a REAL attacker crafting a hostile tarball wouldn't go through
                // this crate's own safe API either. Write the raw name bytes directly, bypassing
                // that validation, so the test actually exercises `unpack_tar_gz_safely`'s own
                // defense rather than being pre-filtered by the archive-writer.
                let name_bytes = name.as_bytes();
                let gnu = header.as_gnu_mut().expect("gnu header");
                gnu.name[..name_bytes.len()].copy_from_slice(name_bytes);
                header.set_cksum();
                builder.append(&header, *content).unwrap();
            }
            builder.finish().unwrap();
        }
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        encoder.write_all(&tar_bytes).unwrap();
        encoder.finish().unwrap()
    }

    #[test]
    fn a_bundle_with_explicit_directory_entries_and_nested_files_unpacks_cleanly() {
        // A real tarball built with e.g. GNU tar (as `tar czf` does) emits an explicit directory
        // entry before the files it contains -- caught for real during the LiteLLM proof run,
        // where `heartbeat-proxy/` is a subdirectory: the first version of this unpacker tried to
        // `fs::write` the directory entry itself and failed with "Is a directory".
        let dest = tempfile::tempdir().unwrap();
        let mut tar_bytes = Vec::new();
        {
            let mut builder = tar::Builder::new(&mut tar_bytes);
            builder.append_dir("heartbeat-proxy", ".").unwrap();
            let mut header = tar::Header::new_gnu();
            let content = b"FROM python:3.12-slim\n";
            header.set_size(content.len() as u64);
            header.set_mode(0o644);
            header.set_cksum();
            builder.append_data(&mut header, "heartbeat-proxy/Dockerfile", &content[..]).unwrap();
            builder.finish().unwrap();
        }
        let mut encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        encoder.write_all(&tar_bytes).unwrap();
        let archive = encoder.finish().unwrap();

        unpack_tar_gz_safely(&archive, dest.path()).unwrap();
        assert!(dest.path().join("heartbeat-proxy").is_dir());
        assert!(dest.path().join("heartbeat-proxy/Dockerfile").is_file());
    }

    #[test]
    fn a_normal_bundle_unpacks_cleanly() {
        let dest = tempfile::tempdir().unwrap();
        let archive = make_tar_gz(&[("docker-compose.yml", b"services: {}\n"), ("verify.sh", b"#!/bin/sh\n")]);
        unpack_tar_gz_safely(&archive, dest.path()).unwrap();
        assert!(dest.path().join("docker-compose.yml").exists());
        assert!(dest.path().join("verify.sh").exists());
    }

    #[test]
    fn a_path_traversal_entry_is_refused_before_writing_anything() {
        let dest = tempfile::tempdir().unwrap();
        let archive = make_tar_gz(&[
            ("docker-compose.yml", b"services: {}\n"),
            ("../../etc/cron.d/evil", b"* * * * * root rm -rf /\n"),
        ]);
        let result = unpack_tar_gz_safely(&archive, dest.path());
        assert!(result.is_err());
        // Nothing from this malicious archive should have landed outside the scratch dir.
        assert!(!std::path::Path::new("/etc/cron.d/evil").exists());
    }

    #[test]
    fn an_absolute_path_entry_is_refused() {
        let dest = tempfile::tempdir().unwrap();
        let archive = make_tar_gz(&[("/etc/passwd", b"pwned\n")]);
        assert!(unpack_tar_gz_safely(&archive, dest.path()).is_err());
    }

    #[test]
    fn f12_a_body_within_the_cap_is_read_in_full() {
        let body = vec![7u8; 1024];
        let got = read_bounded(std::io::Cursor::new(body.clone()), Some(1024), 4096, "test://").unwrap();
        assert_eq!(got, body);
    }

    #[test]
    fn f12_a_declared_content_length_over_the_cap_is_refused_without_reading_the_body() {
        // The reader below would panic if actually read from -- proves the declared-length check
        // short-circuits before any read happens, not just that the end result is an error.
        struct PanicsIfRead;
        impl Read for PanicsIfRead {
            fn read(&mut self, _buf: &mut [u8]) -> std::io::Result<usize> {
                panic!("must not read when the declared Content-Length already exceeds the cap");
            }
        }
        let err = read_bounded(PanicsIfRead, Some(10_000_000), 4096, "test://").unwrap_err();
        assert!(err.contains("10000000 bytes"), "got: {err}");
        assert!(err.contains("4096-byte cap"), "got: {err}");
    }

    #[test]
    fn f12_a_missing_or_lying_content_length_does_not_bypass_the_cap() {
        // No declared length at all (the HTTP/1.0-chunked-transfer-encoding-with-no-Content-Length
        // case) -- the actual body is what gets capped.
        let oversized = vec![9u8; 5000];
        let err = read_bounded(std::io::Cursor::new(oversized), None, 4096, "test://").unwrap_err();
        assert!(err.contains("exceeded the 4096-byte cap"), "got: {err}");

        // A declared length that UNDERSTATES the real body (a lying/malicious server) must not
        // let the oversized body through either.
        let lying = vec![9u8; 5000];
        let err = read_bounded(std::io::Cursor::new(lying), Some(10), 4096, "test://").unwrap_err();
        assert!(err.contains("exceeded the 4096-byte cap"), "got: {err}");
    }

    #[test]
    fn f12_a_body_exactly_at_the_cap_is_accepted_not_mistaken_for_oversized() {
        let exact = vec![1u8; 4096];
        let got = read_bounded(std::io::Cursor::new(exact.clone()), None, 4096, "test://").unwrap();
        assert_eq!(got.len(), 4096);
        assert_eq!(got, exact);
    }

    /// F11: a small archive that inflates past the total cap is refused part-way.
    #[test]
    fn an_archive_inflating_past_the_total_cap_is_refused() {
        let zeros = vec![0u8; 600 * 1024];
        let archive = make_tar_gz(&[("a.bin", &zeros), ("b.bin", &zeros)]);
        assert!(archive.len() < 10 * 1024, "the bomb stays tiny compressed ({} bytes)", archive.len());
        let dir = tempfile::tempdir().unwrap();
        let err = unpack_tar_gz_safely_capped(&archive, dir.path(), 1024 * 1024).unwrap_err();
        assert!(err.contains("more than"), "{err}");
        // within the cap it unpacks fine
        let dir = tempfile::tempdir().unwrap();
        unpack_tar_gz_safely_capped(&archive, dir.path(), 2 * 1024 * 1024).unwrap();
        assert_eq!(std::fs::metadata(dir.path().join("b.bin")).unwrap().len(), 600 * 1024);
    }

    #[test]
    fn redirects_may_not_leave_https() {
        let https = reqwest::Url::parse("https://example.invalid/bundle.tar.gz").unwrap();
        let http = reqwest::Url::parse("http://example.invalid/bundle.tar.gz").unwrap();
        assert!(redirect_allowed(&https, 0).is_ok());
        assert!(redirect_allowed(&http, 0).unwrap_err().contains("non-HTTPS"));
        assert!(redirect_allowed(&https, MAX_REDIRECTS).is_err());
    }

    #[test]
    fn only_public_addresses_pass_the_manifest_location_check() {
        for ip in ["8.8.8.8", "1.1.1.1", "93.184.216.34", "2606:4700:4700::1111"] {
            assert!(ip_is_public(ip.parse().unwrap()), "{ip}");
        }
        for ip in [
            "127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "0.0.0.0", "100.64.0.1", "224.0.0.1",
            "255.255.255.255", "198.18.0.1", "::1", "::", "fd00::1", "fe80::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1",
        ] {
            assert!(!ip_is_public(ip.parse().unwrap()), "{ip}");
        }
    }

    /// Finding 6 (SSRF side): a manifest-supplied https URL naming an internal host is refused
    /// before any connection is made.
    #[test]
    fn a_manifest_supplied_url_pointing_at_internal_hosts_is_refused() {
        for url in [
            "https://127.0.0.1/bundle.tar.gz",
            "https://10.0.0.5:8443/bundle.tar.gz",
            "https://169.254.169.254/latest/meta-data/",
            "https://[::1]/bundle.tar.gz",
            "https://[fd00::1]/bundle.tar.gz",
            "https://192.168.0.1/x",
            "https://localhost/bundle.tar.gz",
        ] {
            let err = fetch_bytes_untrusted(url, None).unwrap_err();
            assert!(err.contains("non-public"), "{url}: {err}");
        }
        assert!(fetch_bytes_untrusted("http://example.invalid/b", None).unwrap_err().contains("plain HTTP is refused"));
    }

    #[test]
    fn the_private_fetch_opt_out_is_operator_set_only() {
        assert!(!private_fetch_allowed(&|_| None));
        assert!(!private_fetch_allowed(&|_| Some("0".into())));
        assert!(private_fetch_allowed(&|n| (n == ALLOW_PRIVATE_FETCH_ENV).then(|| "1".to_string())));
    }

    /// Finding 6 (local side): a manifest cannot make the agent read arbitrary local files, and the
    /// refusal is identical whether the file exists or not.
    #[test]
    fn a_manifest_supplied_local_path_is_read_only_inside_the_operators_directory() {
        let root = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        std::fs::write(root.path().join("bundle.tar.gz"), b"inside").unwrap();
        std::fs::create_dir(root.path().join("sub")).unwrap();
        std::fs::write(root.path().join("sub/b.bin"), b"nested").unwrap();
        std::fs::write(outside.path().join("secret"), b"outside").unwrap();

        assert_eq!(fetch_bytes_untrusted("bundle.tar.gz", Some(root.path())).unwrap(), b"inside");
        assert_eq!(fetch_bytes_untrusted("sub/b.bin", Some(root.path())).unwrap(), b"nested");
        let abs_inside = root.path().join("bundle.tar.gz");
        assert_eq!(fetch_bytes_untrusted(abs_inside.to_str().unwrap(), Some(root.path())).unwrap(), b"inside");

        let existing = outside.path().join("secret");
        let missing = outside.path().join("nope");
        let e1 = fetch_bytes_untrusted(existing.to_str().unwrap(), Some(root.path())).unwrap_err();
        let e2 = fetch_bytes_untrusted(missing.to_str().unwrap(), Some(root.path())).unwrap_err();
        assert!(e1.contains("must be an https:// URL"), "{e1}");
        assert_eq!(e1.replace(existing.to_str().unwrap(), "X"), e2.replace(missing.to_str().unwrap(), "X"), "no existence oracle");
        assert!(fetch_bytes_untrusted("../secret", Some(&root.path().join("sub"))).is_err());
        assert!(fetch_bytes_untrusted("bundle.tar.gz", None).is_err(), "no root, no local reads");
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(outside.path().join("secret"), root.path().join("link")).unwrap();
            assert!(fetch_bytes_untrusted("link", Some(root.path())).is_err(), "a symlink out of the root is refused");
        }
    }
}
