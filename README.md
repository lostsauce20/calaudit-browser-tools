# CalAudit Browser Tools

A collection of privacy-conscious, browser-based utilities published by [CalAudit](https://calaudit.org/tools/).

Most tools run entirely in the browser and do not require a backend. The audio transcriber loads its runtime and speech model from third-party CDNs/model hosting after the user initializes it.

## Included tools

| Tool | Purpose | Live version |
|---|---|---|
| ADB Cache Builder | Helps generate an ADB-assisted workflow for clearing Android app caches | https://calaudit.org/tools/adb-cache-builder/ |
| Audio Transcriber | Browser-based audio-to-text transcription using Whisper/Transformers.js | https://calaudit.org/tools/audio-transcriber/ |
| Biometric Masker | Adds adjustable image noise/distortion effects | https://calaudit.org/tools/biometric-masker/ |
| CalAuditAuth | Offline TOTP (2FA) authenticator and AES-256-GCM encrypted vault | https://calaudit.org/tools/calauditauth/ |
| EXIF Scrubber | Re-encodes supported images to reduce embedded metadata | https://calaudit.org/tools/exif-scrubber/ |
| Knox-Keene Audit | Estimates California DMHC grievance and timely-access dates | https://calaudit.org/tools/knox-keene-audit/ |
| Link Sanitizer | Removes common tracking parameters from URLs | https://calaudit.org/tools/link-sanitizer/ |
| Magic Byte Auditor | Compares file extensions with common file signatures | https://calaudit.org/tools/magic-byte-auditor/ |
| Privacy Scrubber | Local browser-based PDF redaction and flattening | https://calaudit.org/tools/privacy-scrubber/ |
| Sub-Bass Analyzer | Client-side Web Audio FFT scanner for car audio & home theater sub-bass analysis | https://calaudit.org/tools/subbass-analyzer/ |
| Text Cloaker | Encodes/extracts reversible zero-width Unicode payloads | https://calaudit.org/tools/text-cloaker/ |
| Text Encryptor | AES-GCM text encryption/decryption with a password-derived key | https://calaudit.org/tools/text-encryptor/ |
| Token Forge | Generates cryptographically random strings in the browser | https://calaudit.org/tools/token-forge/ |
| WebP Converter | Converts JPEG/PNG images to WebP locally | https://calaudit.org/tools/webp-converter/ |
| WebRTC Leak Auditor | Client-side WebRTC leak test and browser fingerprint surface auditor | https://calaudit.org/tools/webrtc-leak-auditor/ |

## Repository structure

Each utility lives in its own directory and is intentionally lightweight:

```text
adb-cache-builder/
audio-transcriber/
biometric-masker/
calauditauth/
exif-scrubber/
knox-keene-audit/
link-sanitizer/
magic-byte-auditor/
privacy-scrubber/
subbass-analyzer/
text-cloaker/
text-encryptor/
token-forge/
webp-converter/
webrtc-leak-auditor/
```

The PDF redaction tool includes local copies of jsPDF and PDF.js. See [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).

## Running locally

For most tools, a simple local HTTP server is enough:

```bash
python3 -m http.server 8000
```

Then open the relevant directory under `http://localhost:8000/`.

### Audio transcriber note

`audio-transcriber/index.html` currently creates its worker from the production path:

```text
/tools/audio-transcriber/transcriber-worker-hf-3.8.1.js
```

That path matches the CalAudit production site. If you deploy this repository beneath a subdirectory (for example, a GitHub Pages project site), adjust that absolute path or configure the site so `/tools/` resolves correctly.

## GitHub Pages note

This repository is structured primarily as the source for the CalAudit production tools. Internal links and canonical metadata intentionally reference `https://calaudit.org/tools/...` and several navigation links use absolute `/tools/...` paths.

If you want a standalone GitHub Pages mirror, those paths should be adapted first rather than publishing the repository unchanged under a project subpath.

## Publishing this repository with GitHub CLI

After extracting the repository and reviewing it:

```bash
git init
git add .
git commit -m "Publish CalAudit browser tools"
git branch -M main
gh repo create calaudit-browser-tools --public --source=. --remote=origin --push
```

Change the repository name or visibility before running the final command if desired.

## Security / privacy review

Before publishing changes, avoid committing credentials, private data, exported logs, or local environment files. This repository currently contains static client-side source and bundled third-party browser libraries; it does not require an API key to operate the included tools.

## Project license

No project-wide license has been selected in this repository. Until the owner explicitly chooses one, normal copyright rules apply to the original CalAudit source code. Third-party components remain under their own licenses as described in [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md).
