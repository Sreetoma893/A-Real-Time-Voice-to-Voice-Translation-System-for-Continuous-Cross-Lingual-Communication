# NeuralBridge Online Translator

This is a separate online version of your translator project. It keeps the same overall idea as the offline build, but this version is designed to use the internet for translation.

## What It Includes

- online text translation with automatic language detection
- browser-first realtime voice input so speech lands live in the input box
- translated text streaming into the output box with continuous voice playback
- local translation memory for saving corrected translations
- a simple Python CLI and a local web app

## Project Structure

- `translator_online.py`: terminal launcher
- `webapp_server_online.py`: local web server for the browser app
- `online_translator/`: Python backend package
- `webapp/`: browser UI

## Run The CLI

From the workspace root:

```powershell
.\.venv\Scripts\python.exe project_online\translator_online.py
```

Single text translation:

```powershell
.\.venv\Scripts\python.exe project_online\translator_online.py --text "ami bhalo" --source-lang auto --target-lang en
```

## Run The Web App

```powershell
.\.venv\Scripts\python.exe project_online\webapp_server_online.py
```

Then open:

`http://127.0.0.1:8010`

For mobile or another device on the same Wi-Fi, open:

`http://<your-computer-lan-ip>:8010`

If the phone still cannot connect, allow Python through Windows Defender Firewall for private networks.

## Deploy On Render

Use these settings for a Python web service:

- Build command: `pip install -r requirements.txt`
- Start command: `python webapp_server_online.py`

Render provides the `PORT` environment variable automatically, and the app uses it when deployed.

## Run With Local HTTPS For Mobile Voice

Generate a local self-signed certificate:

```powershell
powershell -ExecutionPolicy Bypass -File project_online\generate_https_cert.ps1
```

Then start the server with HTTPS enabled:

```powershell
$env:ONLINE_TRANSLATOR_CERTFILE="D:\project\project_online\certs\localhost-cert.pem"
$env:ONLINE_TRANSLATOR_KEYFILE="D:\project\project_online\certs\localhost-key.pem"
.\.venv\Scripts\python.exe project_online\webapp_server_online.py
```

Then open:

`https://<your-computer-lan-ip>:8010`

## Notes

- This project uses an online Google Translate web endpoint, so internet access is required for live translation.
- The realtime page now avoids the old recorded-chunk backend capture flow. `Backend live` and `Browser speech` both use live browser speech capture, while translation and voice output stay online.
- Saved corrections are stored locally during runtime and are excluded from GitHub by `.gitignore`.
- Browser voice recognition depends on browser support and may use the browser's online speech service.
- Note: Realtime voice mode works best on desktop/laptop browsers. Mobile browsers may limit continuous microphone capture, speech recognition, or audio playback.
