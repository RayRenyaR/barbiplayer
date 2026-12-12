# BarbiPlayer

Reproductor y visualizador de música ligero para escritorio (Windows) hecho con **HTML/CSS/JS puro** y un backend local en **Python + Flask**.

## Características

- **Estética retro / MS Paint:** bordes con filtro SVG *boiled* (squigglevision), tipografía `DynaPuff` y micro-interacciones *bouncy*.
- **Tocadiscos & Web Audio API:** visualizador en Canvas 2D con onda en tiempo real, espectro radial, carátula fija reactiva a los graves y fondo dinámico extraído de la portada.
- **Modo oscuro coherente:** alterna entre tema claro y oscuro verde/cozy desde la cabecera sin neones estridentes.
- **Cola de descargas local:** descarga audio en `.mp3` con carátula y metadatos incrustados usando `yt-dlp` + `ffmpeg`, o prueba el visualizador cargando un `.mp3` local.

## Requisitos

- **Python 3.10+**
- **yt-dlp** y **Flask** (`pip install -r requirements.txt`)
- **FFmpeg** disponible en el `PATH` (`ffmpeg -version`, o instalar en Windows con `winget install Gyan.FFmpeg`)

## Cómo ejecutar

1. Instala las dependencias:
   ```powershell
   python -m venv venv
   .\venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```
2. Inicia el servidor y el worker en dos terminales (o usa `start.bat` si lo tienes configurado):
   ```powershell
   python backend/server.py
   ```
   ```powershell
   python backend/worker.py
   ```
3. Abre `http://127.0.0.1:5000` en tu navegador.
