//! The harness's ENTIRE tool surface: `read_file`, `write_file`, `rebuild`. No bash, no arbitrary
//! command execution -- these three functions are the whole attack surface a `SignedTask` can
//! reach through, and every one of them is containment-checked against the bundle directory.

use crate::containment::resolve_in_bundle;
use installer_engine::process::run_bounded;
use std::path::Path;
use std::time::Duration;

/// Same order of magnitude as `installer_engine::fetch`'s `MAX_FETCH_BYTES` discipline (F.12) --
/// a bundle's source files are never legitimately this large; a cap here is cheap insurance
/// against a runaway model dumping enormous content into a single write.
const MAX_FILE_BYTES: u64 = 4 * 1024 * 1024; // 4 MiB

const REBUILD_TIMEOUT: Duration = Duration::from_secs(300);

pub fn read_file(bundle_dir: &Path, relative_path: &str) -> Result<String, String> {
    let target = resolve_in_bundle(bundle_dir, relative_path)?;
    let meta = std::fs::metadata(&target).map_err(|e| format!("stat {relative_path}: {e}"))?;
    if meta.len() > MAX_FILE_BYTES {
        return Err(format!("{relative_path} is {} bytes, over the {MAX_FILE_BYTES}-byte read cap", meta.len()));
    }
    std::fs::read_to_string(&target).map_err(|e| format!("read {relative_path}: {e}"))
}

pub fn write_file(bundle_dir: &Path, relative_path: &str, content: &str) -> Result<(), String> {
    if content.len() as u64 > MAX_FILE_BYTES {
        return Err(format!("refusing to write {relative_path}: {} bytes exceeds the {MAX_FILE_BYTES}-byte cap", content.len()));
    }
    let target = resolve_in_bundle(bundle_dir, relative_path)?;
    // `resolve_in_bundle` has verified the location without creating anything; the directories
    // are created only now that it is known to be inside the bundle.
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("create {}: {e}", parent.display()))?;
    }
    std::fs::write(&target, content).map_err(|e| format!("write {relative_path}: {e}"))
}

/// Runs `docker compose -f <compose_file> build` scoped to `bundle_dir` -- never `up`, never
/// `down`. Same process-group-kill-on-timeout discipline as everywhere else in this codebase
/// (`installer_engine::process::run_bounded`, itself copying `ct-agent`'s
/// `run_service_handler_with_timeout`, #183) -- never a bare `Command::new`.
///
/// The model can edit the compose file with `write_file`, so the SAME guardrail scan activation
/// ran (`installer_engine::guardrails::scan_compose`, strict default policy) runs again on the
/// file as it is NOW, immediately before every build. Any violation, or a compose file that does
/// not parse, refuses the build.
pub fn rebuild(bundle_dir: &Path, compose_file: &str) -> Result<String, String> {
    let compose_path = resolve_in_bundle(bundle_dir, compose_file)?;
    let compose_yaml = std::fs::read_to_string(&compose_path).map_err(|e| format!("rebuild refused: cannot read {compose_file}: {e}"))?;
    let violations = installer_engine::guardrails::scan_compose(&compose_yaml, bundle_dir)
        .map_err(|e| format!("rebuild refused: guardrail_scan_error: {e}"))?;
    if !violations.is_empty() {
        let detail = violations.iter().map(|v| format!("{}[{}]: {}", v.service, v.rule, v.detail)).collect::<Vec<_>>().join("; ");
        return Err(format!("rebuild refused: guardrail_violations: {detail}"));
    }
    let outcome = run_bounded("docker", &["compose", "-f", compose_file, "build"], bundle_dir, &[], REBUILD_TIMEOUT)?;
    if outcome.timed_out {
        return Err(format!("rebuild timed out after {}s", REBUILD_TIMEOUT.as_secs()));
    }
    if outcome.exit_code != Some(0) {
        return Err(format!("rebuild exited {:?}: {}", outcome.exit_code, outcome.stderr));
    }
    Ok(outcome.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_then_write_round_trips_inside_the_bundle() {
        let dir = tempfile::tempdir().unwrap();
        write_file(dir.path(), "app.py", "print('hi')").unwrap();
        assert_eq!(read_file(dir.path(), "app.py").unwrap(), "print('hi')");
    }

    #[test]
    fn write_refuses_to_touch_dot_env() {
        let dir = tempfile::tempdir().unwrap();
        assert!(write_file(dir.path(), ".env", "SECRET=leak").is_err());
    }

    #[test]
    fn read_refuses_a_path_escaping_the_bundle() {
        let dir = tempfile::tempdir().unwrap();
        assert!(read_file(dir.path(), "../../etc/passwd").is_err());
    }

    #[test]
    fn write_refuses_oversized_content() {
        let dir = tempfile::tempdir().unwrap();
        let huge = "a".repeat((MAX_FILE_BYTES + 1) as usize);
        assert!(write_file(dir.path(), "big.txt", &huge).is_err());
    }

    const HARDENED: &str = "services:\n  web:\n    image: example.invalid/app@sha256:0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef\n    read_only: true\n    cap_drop: [ALL]\n    security_opt: [\"no-new-privileges:true\"]\n    pids_limit: 64\n    mem_limit: 256m\n";

    /// F4: a compose file the model rewrote after activation is scanned again; a violating one
    /// never reaches `docker`.
    #[test]
    fn rebuild_refuses_a_compose_file_the_model_made_dangerous() {
        let dir = tempfile::tempdir().unwrap();
        for evil in [
            format!("{HARDENED}    privileged: true\n"),
            format!("{HARDENED}    network_mode: host\n"),
            format!("{HARDENED}    volumes: [\"/:/host\"]\n"),
            format!("x: &e {{privileged: true}}\n{}", HARDENED.replace("    read_only", "    <<: *e\n    read_only")),
        ] {
            write_file(dir.path(), "docker-compose.yml", &evil).unwrap();
            let err = rebuild(dir.path(), "docker-compose.yml").unwrap_err();
            assert!(err.starts_with("rebuild refused: guardrail"), "{err}");
        }
    }

    #[test]
    fn rebuild_refuses_an_unparsable_or_missing_compose_file_before_running_docker() {
        let dir = tempfile::tempdir().unwrap();
        assert!(rebuild(dir.path(), "docker-compose.yml").unwrap_err().starts_with("rebuild refused"));
        write_file(dir.path(), "docker-compose.yml", "services: [").unwrap();
        assert!(rebuild(dir.path(), "docker-compose.yml").unwrap_err().starts_with("rebuild refused"));
        assert!(rebuild(dir.path(), "../outside.yml").is_err());
    }

    /// A clean file gets past the scan (it then fails only because there is no docker daemon
    /// to build with in a unit test -- the error is NOT a guardrail refusal).
    #[test]
    fn rebuild_lets_a_clean_compose_file_reach_the_build_step() {
        let dir = tempfile::tempdir().unwrap();
        write_file(dir.path(), "docker-compose.yml", HARDENED).unwrap();
        if let Err(e) = rebuild(dir.path(), "docker-compose.yml") {
            assert!(!e.contains("guardrail"), "{e}");
        }
    }
}
