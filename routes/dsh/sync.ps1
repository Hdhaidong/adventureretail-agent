# DSH mount sync/verify for marketplace-ops
# Purpose: verify fact-source SKILL.md matches the DSH mount copy; optionally attempt copy.
# Usage:
#   powershell -NoProfile -ExecutionPolicy Bypass -File sync.ps1            (verify only)
#   powershell -NoProfile -ExecutionPolicy Bypass -File sync.ps1 -AttemptCopy
# NOTE (2026-12-12 field test): shell Copy-Item into .dsh\ is DENIED by the DSH file
# sandbox (UnauthorizedAccessException). The supported sync path is the agent using the
# DSH write tool to mirror fact-source -> mount. This script therefore verifies hashes
# and, on mismatch, prints the exact mirror instruction. -AttemptCopy is best-effort.

param([switch]$AttemptCopy)

$ErrorActionPreference = 'Continue'
$src = 'C:\Users\HD\adventure-retail\skills\marketplace-ops\SKILL.md'
$dst = 'C:\Users\HD\.dsh\skills\marketplace-ops\SKILL.md'

if (-not (Test-Path $src)) { Write-Output "FAIL src missing: $src"; exit 1 }
if (-not (Test-Path $dst)) { Write-Output "FAIL dst missing: $dst"; exit 1 }

$srcHash = (Get-FileHash $src).Hash
$dstHash = (Get-FileHash $dst).Hash

if ($srcHash -eq $dstHash) {
    Write-Output "VERIFY OK: mount matches fact source ($srcHash)"
    exit 0
}

Write-Output "MISMATCH: fact source and mount differ."
Write-Output "  src: $src ($srcHash)"
Write-Output "  dst: $dst ($dstHash)"
Write-Output "ACTION: agent must mirror src to dst with the DSH write tool (shell copy is sandbox-denied)."

if ($AttemptCopy) {
    try {
        Copy-Item $src $dst -Force
        $now = (Get-FileHash $dst).Hash
        Write-Output ("COPY attempted | hash-match now: {0}" -f ($srcHash -eq $now))
    } catch [System.UnauthorizedAccessException] {
        Write-Output "COPY DENIED by DSH sandbox (expected). Use the DSH write tool instead."
    }
}
exit 2
