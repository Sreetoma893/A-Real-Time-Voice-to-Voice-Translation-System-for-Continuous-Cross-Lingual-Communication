# 🌐 NeuralBridge — Real-Time Voice-to-Voice Translation System

<p align="center">
  <b>Breaking Language Barriers Through Real-Time Speech Translation</b>
</p>

<p align="center">
  An intelligent multilingual voice translation system designed to enable continuous cross-lingual communication through speech recognition, machine translation, and speech synthesis.
</p>

---

## 📌 Overview

**NeuralBridge** is a real-time voice-to-voice translation system that helps people communicate across different languages by transforming spoken language into translated speech.

The system integrates **Automatic Speech Recognition (ASR), Neural Machine Translation (NMT), and Text-to-Speech (TTS)** into a continuous translation pipeline. It supports incremental processing, allowing recognized speech to be translated progressively rather than waiting for an entire conversation to finish.

The project includes both a command-line interface and a browser-based web application, making the translation system accessible through different interfaces.

The online version uses internet-based translation services to provide multilingual translation functionality.

---

## ✨ Key Features

- 🎙️ **Real-Time Voice Input** — Capture spoken language through browser-based speech recognition.
- 🌍 **Multilingual Translation** — Translate text between different languages with automatic source-language detection.
- 🗣️ **Voice-to-Voice Translation** — Convert spoken input into translated text and synthesized speech.
- ⚡ **Incremental Processing** — Process and translate incoming speech progressively for a more continuous conversational experience.
- 🔊 **Continuous Speech Playback** — Deliver translated speech through queued audio playback.
- 📝 **Live Transcription** — Display recognized speech directly in the interface.
- 🔄 **Translation Memory** — Store corrected translations locally during runtime to improve consistency.
- 🛡️ **Fallback Handling** — Handle translation and processing failures more gracefully.
- 💻 **Command-Line Interface** — Perform translation directly through the terminal.
- 🌐 **Web Application** — Access the translator through a browser-based interface.
- 📱 **Local Network Access** — Access the application from other devices connected to the same network.
- ☁️ **Cloud Deployment Support** — Deploy the online application using platforms such as Render.

---

## 🏗️ System Architecture

The system follows a modular speech translation pipeline:

```text
        🎤 Speech Input
              │
              ▼
    Speech Recognition (ASR)
              │
              ▼
       Recognized Text
              │
              ▼
   Machine Translation (NMT)
              │
              ▼
      Translated Text
              │
              ▼
      Speech Synthesis (TTS)
              │
              ▼
      🔊 Translated Audio
```

### Processing Pipeline

1. **Speech Input:** The user speaks through a microphone.
2. **Speech Recognition:** Speech recognition converts spoken language into text.
3. **Language Detection:** The system identifies the source language when automatic detection is enabled.
4. **Translation:** The recognized text is translated into the selected target language.
5. **Speech Synthesis:** The translated text is converted into spoken audio.
6. **Audio Playback:** Translated speech is delivered through continuous audio playback.

The pipeline is designed to support incremental translation and continuous communication.

---

## 🖥️ Application Interfaces

### 1. Web Application

The browser-based interface provides an interactive translation experience with live voice input, translated text, and audio output.

Features include:

- Browser-based speech recognition
- Live transcription
- Text translation
- Continuous voice output
- Interactive translation controls

### 2. Command-Line Interface

The command-line version allows users to translate text directly from the terminal.

It supports:

- Text-based translation
- Source-language selection
- Target-language selection
- Automatic source-language detection

---

## 📂 Project Structure

```text
A-Real-Time-Voice-to-Voice-Translation-System/
│
├── online_translator/
│   └── Core online translation modules
│
├── webapp/
│   └── Browser-based application interface
│
├── translator_online.py
│   └── Command-line translation entry point
│
├── webapp_server_online.py
│   └── Web application server
│
├── requirements.txt
│   └── Python dependencies
│
└── README.md
```

---

## 🛠️ Tech Stack

| Technology | Purpose |
|---|---|
| Python | Backend development and application logic |
| HTML | Web interface structure |
| CSS | UI styling and responsive design |
| JavaScript | Interactive frontend functionality |
| Speech Recognition | Real-time speech-to-text |
| Machine Translation | Multilingual text translation |
| Text-to-Speech | Translated speech generation |
| HTTP | Communication with online translation services |
| Git & GitHub | Version control and project management |
| Render | Cloud deployment |

---

## ⚙️ Installation & Setup

### Prerequisites

Make sure you have the following installed:

- Python 3.10 or compatible version
- Git
- Internet connection

### 1. Clone the Repository

```bash
git clone https://github.com/Sreetoma893/A-Real-Time-Voice-to-Voice-Translation-System-for-Continuous-Cross-Lingual-Communication.git
```

Navigate to the project directory:

```bash
cd A-Real-Time-Voice-to-Voice-Translation-System-for-Continuous-Cross-Lingual-Communication
```

### 2. Create a Virtual Environment

**Windows:**

```bash
python -m venv .venv
```

Activate it:

```bash
.venv\Scripts\activate
```

**Linux/macOS:**

```bash
python3 -m venv .venv
```

```bash
source .venv/bin/activate
```

### 3. Install Dependencies

```bash
pip install -r requirements.txt
```

---

## 🚀 Usage

### Run the Command-Line Translator

Start the CLI application:

```bash
python translator_online.py
```

### Translate Text Directly

You can also provide text directly through command-line arguments:

```bash
python translator_online.py --text "Hello, how are you?" --source-lang auto --target-lang en
```

Replace `en` with your desired target-language code.

### Run the Web Application

Start the web server:

```bash
python webapp_server_online.py
```

Open the application in your browser:

```text
http://127.0.0.1:8010
```

---

## 📱 Access From Other Devices

To access the web application from another device connected to the same Wi-Fi network:

1. Start the web server on your computer.
2. Find your computer's local IP address.
3. Open the following address on your phone or another device:

```text
http://<your-computer-local-ip>:8010
```

Replace `<your-computer-local-ip>` with your computer's actual local IP address.

If the connection is blocked, check your firewall settings and allow the application to communicate over your private network.

---

## ☁️ Deployment

The application can be deployed as a Python web service using **Render**.

### Deployment Configuration

| Setting | Value |
|---|---|
| Environment | Python |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `python webapp_server_online.py` |

The application uses the environment-provided port when running in a deployment environment.

### Deployment Steps

1. Push the repository to GitHub.
2. Create a new Web Service on Render.
3. Connect your GitHub repository.
4. Configure the build and start commands.
5. Deploy the application.

---

## ⚠️ Limitations

- An active internet connection is required for online translation.
- Speech recognition functionality depends on browser compatibility and the browser's speech recognition service.
- Speech recognition availability and accuracy may vary across browsers, languages, accents, and environmental noise.
- Continuous microphone input and audio playback may behave differently on mobile browsers.
- Translation quality depends on the underlying translation service.
- The online version is not a fully offline translation system.

---

## 🔮 Future Improvements

- [ ] Improve low-latency speech processing.
- [ ] Expand multilingual speech support.
- [ ] Improve translation accuracy and contextual understanding.
- [ ] Add more robust audio-streaming capabilities.
- [ ] Introduce speaker-aware translation.
- [ ] Improve mobile browser compatibility.
- [ ] Add conversation history and export functionality.
- [ ] Integrate locally hosted ASR, translation, and TTS models for offline operation.
- [ ] Enhance deployment scalability and reliability.

---

## 🎯 Applications

NeuralBridge can be useful in scenarios such as:

- 🌍 Cross-lingual conversations
- 🧑‍💻 Remote communication
- 🎓 Educational environments
- 🧳 Travel and tourism
- 🤝 Multilingual collaboration
- ♿ Language accessibility

---

## 👩‍💻 Author

**Sreetoma Ghosh**

B.Tech in Information Technology | Software Development | AI & Machine Learning

- GitHub: [@Sreetoma893](https://github.com/Sreetoma893)

---

## 📄 License

Please refer to the repository for licensing information.

---

<p align="center">
  <b>Building technology that makes communication across languages easier.</b>
</p>
