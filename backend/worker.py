import json
from pathlib import Path
import subprocess
import sys
import time

# rutas principales del proyecto
BASE_DIR = Path(__file__).resolve().parent.parent
STORAGE_DIR = BASE_DIR / "storage"
LIBRARY_DIR = STORAGE_DIR / "library"
QUEUE_FILE = STORAGE_DIR / "queue.json"
INDEX_FILE = STORAGE_DIR / "index.json"

POLL_INTERVAL_SECONDS = 2


def ensure_storage():
    # crea carpetas y archivos json si aun no existen
    LIBRARY_DIR.mkdir(parents=True, exist_ok=True)
    if not QUEUE_FILE.exists():
        write_json(QUEUE_FILE, [])
    if not INDEX_FILE.exists():
        write_json(INDEX_FILE, [])


def read_json(path):
    # lee una lista desde json evitando fallos si el archivo se esta escribiendo
    try:
        with path.open("r", encoding="utf-8") as file:
            data = json.load(file)
            return data if isinstance(data, list) else []
    except (FileNotFoundError, json.JSONDecodeError):
        return []


def write_json(path, data):
    # escribe usando archivo temporal para mantener consistencia con server.py
    tmp_path = path.with_suffix(".tmp")
    with tmp_path.open("w", encoding="utf-8") as file:
        json.dump(data, file, ensure_ascii=False, indent=2)
    tmp_path.replace(path)


def update_queue_item(item_id, **updates):
    # relee la cola antes de guardar para no pisar descargas recien agregadas
    queue = read_json(QUEUE_FILE)
    for item in queue:
        if item.get("id") == item_id:
            item.update(updates)
            break
    write_json(QUEUE_FILE, queue)


def append_to_library(track):
    # agrega la cancion al indice evitando duplicados por id
    library = read_json(INDEX_FILE)
    library = [entry for entry in library if entry.get("id") != track["id"]]
    library.append(track)
    write_json(INDEX_FILE, library)


def download_track(item):
    # descarga el audio en mp3, incrusta metadatos/caratula con ffmpeg y guarda una copia de la portada
    track_id = item["id"]
    url = item["url"]
    output_template = str(LIBRARY_DIR / f"{track_id}.%(ext)s")

    cmd = [
        sys.executable,
        "-m",
        "yt_dlp",
        "--no-playlist",
        "-x",
        "--audio-format",
        "mp3",
        "--audio-quality",
        "0",
        "--embed-thumbnail",
        "--add-metadata",
        "--write-thumbnail",
        "--convert-thumbnails",
        "jpg",
        "--write-info-json",
        "-o",
        output_template,
        url,
    ]

    result = subprocess.run(cmd, capture_output=True, text=True)
    if result.returncode != 0:
        error_lines = [line.strip() for line in result.stderr.splitlines() if line.strip()]
        short_error = error_lines[-1] if error_lines else "error al descargar con yt-dlp"
        raise RuntimeError(short_error)

    audio_path = LIBRARY_DIR / f"{track_id}.mp3"
    if not audio_path.exists():
        raise RuntimeError("no se genero el archivo mp3 (verifica que ffmpeg este instalado)")

    info_path = LIBRARY_DIR / f"{track_id}.info.json"
    info = {}
    if info_path.exists():
        try:
            with info_path.open("r", encoding="utf-8") as file:
                info = json.load(file)
        except json.JSONDecodeError:
            info = {}
        # elimina el json temporal para mantener limpia la carpeta library
        info_path.unlink(missing_ok=True)

    cover_path = LIBRARY_DIR / f"{track_id}.jpg"
    title = info.get("track") or info.get("title") or "Sin titulo"
    artist = info.get("artist") or info.get("uploader") or info.get("channel") or "Desconocido"
    duration = int(info.get("duration") or 0)

    return {
        "id": track_id,
        "title": title,
        "artist": artist,
        "duration": duration,
        "audio_url": f"/library/{track_id}.mp3",
        "cover_url": f"/library/{track_id}.jpg" if cover_path.exists() else "",
    }


def process_next_pending():
    # busca la primera tarea pendiente en storage/queue.json
    queue = read_json(QUEUE_FILE)
    pending_item = next((item for item in queue if item.get("status") == "pending"), None)
    if not pending_item:
        return False

    item_id = pending_item["id"]
    print(f"[worker] descargando ({item_id}): {pending_item['url']}")
    update_queue_item(item_id, status="downloading", error="")

    try:
        track = download_track(pending_item)
        append_to_library(track)
        update_queue_item(
            item_id,
            status="done",
            title=track["title"],
            cover_url=track["cover_url"],
            error="",
        )
        print(f"[worker] listo ({item_id}): {track['title']}")
    except Exception as exc:
        message = str(exc)
        update_queue_item(item_id, status="error", error=message)
        print(f"[worker] error ({item_id}): {message}")

    return True


def main():
    ensure_storage()
    print("worker de barbiplayer activo. vigilando storage/queue.json...")
    while True:
        try:
            worked = process_next_pending()
            if not worked:
                time.sleep(POLL_INTERVAL_SECONDS)
        except KeyboardInterrupt:
            print("\nworker detenido por el usuario.")
            break
        except Exception as exc:
            print(f"[worker] error inesperado: {exc}")
            time.sleep(POLL_INTERVAL_SECONDS)


if __name__ == "__main__":
    main()
