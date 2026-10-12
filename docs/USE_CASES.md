# Everyday workflows

Desktop App Search combines native desktop search and a configurable local assistant. Island Panel adds quick access to calendar and system controls on GNOME 50. Install search alone or follow the [island setup](../README.md#optional-desktop-island-gnome-50).

## Launch an app without leaving your work

Hover or click the island's search icon, type an application name such as `Calculator`, choose a result with Up/Down, and press Enter. Search uses GNOME's installed applications and enabled providers. Files and settings appear only when suitable providers are installed and enabled.

![Application search](images/island-search.png)

## Ask a quick question, then follow up

Configure and start a local model server. Enter “Explain this Python error: …” in the search field and choose **Local AI** or press Ctrl+Enter. Read the streamed response, then use the dedicated reply field for “Show a shorter example.” Markdown and code blocks render inside the conversation.

Dismiss the popup to continue working. Reopening restores the transcript, reading position, and unsent draft. The conversation is kept in memory for the current extension session; it is not a saved notebook. The assistant only receives your submitted text and selected conversation history, so paste the excerpt you want it to explain.

![Conversation and follow-up draft; deterministic demo response](images/island-conversation.png)

## Check your day while keeping the current app visible

Hover over the clock to open the native calendar. Select a date to view events from calendars already connected to GNOME. Move away to close the hover-opened calendar. Connecting calendar accounts happens through GNOME, separately from this project.

![Calendar and selected-day events](images/island-calendar.png)

## Reach system settings and notifications

Hover over or click the battery to open native quick settings. Use the controls GNOME supplies for your hardware, and view media or notifications in the same expanded surface. The clock's popup stays focused on the calendar. The battery gauge and optional time estimate provide a quick charge check; missing estimates are omitted.

![System controls](images/island-controls.png)

## Dictate a prompt instead of typing

Install the optional faster-whisper environment and enable voice in your search configuration. Click the microphone to record, click again to finish, review the transcription, and submit it. The microphone is hidden when voice is disabled. A named Whisper model may download on first use; choose an existing local model path for offline transcription.

## Generate an image while you continue working

Configure an optional local image runner and submit `/image a lighthouse at dusk` or “Genera una imagen de un faro al atardecer.” Follow real sampling progress when the runner provides it, dismiss the popup while it runs, then reopen to view the saved PNG. The runner and model weights are separate installations; this feature does not edit existing images or understand image attachments.

![Optional runner progress, from the standalone search test](images/image-progress.png)

## Keep a minimal desktop or switch back to standalone search

Use the compact island while no popup is open, then expand only the control you need. Disable `island-panel@zaheen.local` to restore the original GNOME panel arrangement and keep Desktop App Search available from its own top-panel icon. Search itself supports GNOME 46 and 50; the island requires GNOME 50.

The assistant provides text responses. GNOME launches selected search results through its normal providers; the model does not execute terminal commands, automate applications, or receive the current screen. Local processing depends on configuring genuinely local inference services. See [privacy and scope](../README.md#privacy-and-scope).
