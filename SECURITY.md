# Security

The chat bridge connects to an explicitly configured HTTP(S) endpoint. By default it accepts only localhost or literal loopback addresses, ignores environment HTTP proxies, and does not follow redirects. Non-loopback endpoints require explicit `ai.allow_remote=true`; use a trusted server and HTTPS on untrusted networks.

Tokens are read from a named environment variable, not example configuration. Model output is rendered as escaped Pango markup and is never evaluated as code. Link buttons open user-selected HTTP(S) links using the system handler. This backend does not execute model tool calls.

A GNOME extension has the privileges of the desktop session. Review changes before installing them. Optional microphone recordings are temporary files removed after transcription or extension cleanup; a forced crash may leave a temporary file behind. Conversation text is not intentionally persisted by this project; inference servers may have their own logging behavior.

No hosted security-reporting channel is configured in this local repository yet. Before publishing, enable private vulnerability reporting on the hosting provider. Do not post credentials, private chats, audio, or exploitable security details in public issues. For now, contact the repository maintainer through an established private channel.
