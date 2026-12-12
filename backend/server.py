from datetime import datetime, timezone
import json
from pathlib import Path
import uuid
from flask import Flask, jsonify, request, send_from_directory

# rutas principales del proyecto
BASE_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIR = BASE_DIR / "frontend"
DANCES_DIR = FRONTEND_DIR / "assets" / "dances"
STORAGE_DIR = BASE_DIR / "storage"
LIBRARY_DIR = STORAGE_DIR / "library"
QUEUE_FILE = STORAGE_DIR / "queue.json"
INDEX_FILE = STORAGE_DIR / "index.json"

app = Flask(__name__, static_folder=str(FRONTEND_DIR), static_url_path="")


def ensure_storage():
    # asegura que existan las carpetas y archivos json base
    LIBRARY_DIR.mkdir(parents=True, exist_ok=True)
    DANCES_DIR.mkdir(parents=True, exist_ok=True)
    if not QUEUE_FILE.exists():
        write_json(QUEUE_FILE, [])
    if not INDEX_FILE.exists():
        write_json(INDEX_FILE, [])


def read_json(path):
    # lee una lista desde un archivo json con fallback seguro
    try:
        with path.open("r", encoding="utf-8") as file:
            data = json.load(file)
            return data if isinstance(data, list) else []
    except (FileNotFoundError, json.JSONDecodeError):
        return []


def write_json(path, data):
    # escribe de forma atomica para evitar lecturas corruptas con worker.py
    tmp_path = path.with_suffix(".tmp")
    with tmp_path.open("w", encoding="utf-8") as file:
        json.dump(data, file, ensure_ascii=False, indent=2)
    tmp_path.replace(path)


@app.route("/")
def serve_index():
    # sirve la pagina principal del reproductor
    return send_from_directory(FRONTEND_DIR, "index.html")


@app.route("/favicon.ico")
def serve_favicon():
    # sirve el icono animado de la morrocoya para evitar 404 en consola
    icon_dir = DANCES_DIR
    icon_path = icon_dir / "morrocoya_dance.svg"
    if icon_path.exists():
        return send_from_directory(icon_dir, "morrocoya_dance.svg", mimetype="image/svg+xml")
    return "", 204


@app.route("/library/<path:filename>")
def serve_library_file(filename):
    # sirve los archivos mp3 y caratulas descargadas
    return send_from_directory(LIBRARY_DIR, filename)


@app.route("/api/library", methods=["GET"])
def get_library():
    # devuelve el indice de canciones descargadas
    return jsonify(read_json(INDEX_FILE))


@app.route("/api/library/<track_id>", methods=["DELETE"])
def delete_library_track(track_id):
    # elimina una cancion del indice y borra su audio y caratula de storage/library
    library = read_json(INDEX_FILE)
    target = next((entry for entry in library if entry.get("id") == track_id), None)
    if not target:
        return jsonify({"error": "cancion no encontrada"}), 404

    updated = [entry for entry in library if entry.get("id") != track_id]
    write_json(INDEX_FILE, updated)

    # borra los archivos asociados verificando que esten dentro de storage/library
    for url_key in ("audio_url", "cover_url"):
        rel_url = str(target.get(url_key, "")).strip()
        if rel_url.startswith("/library/"):
            filename = Path(rel_url).name
            file_path = (LIBRARY_DIR / filename).resolve()
            if file_path.parent == LIBRARY_DIR.resolve():
                file_path.unlink(missing_ok=True)

    return jsonify({"deleted": track_id}), 200


@app.route("/api/dances", methods=["GET"])
def get_dances():
    # lista los gifs de baile disponibles en frontend/assets/dances
    if not DANCES_DIR.exists():
        return jsonify([])
    gifs = sorted(
        f"/assets/dances/{path.name}"
        for path in DANCES_DIR.iterdir()
        if path.is_file() and path.suffix.lower() == ".gif"
    )
    return jsonify(gifs)


@app.route("/api/queue", methods=["GET"])
def get_queue():
    # devuelve la cola de descargas actual
    return jsonify(read_json(QUEUE_FILE))


@app.route("/api/queue", methods=["POST"])
def add_to_queue():
    # agrega una nueva url a la cola con estado pending
    payload = request.get_json(silent=True) or {}
    url = str(payload.get("url", "")).strip()

    if not url or not (url.startswith("http://") or url.startswith("https://")):
        return jsonify({"error": "ingresa una url valida que empiece con http:// o https://"}), 400

    queue = read_json(QUEUE_FILE)
    item = {
        "id": uuid.uuid4().hex[:8],
        "url": url,
        "title": "",
        "status": "pending",
        "error": "",
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    queue.append(item)
    write_json(QUEUE_FILE, queue)

    return jsonify(item), 201


@app.route("/api/queue/<item_id>", methods=["DELETE"])
def delete_queue_item(item_id):
    # elimina un elemento puntual de storage/queue.json
    queue = read_json(QUEUE_FILE)
    updated = [item for item in queue if item.get("id") != item_id]
    if len(updated) == len(queue):
        return jsonify({"error": "descarga no encontrada"}), 404

    write_json(QUEUE_FILE, updated)
    return jsonify({"deleted": item_id}), 200


@app.route("/api/queue", methods=["DELETE"])
def clear_queue():
    # limpia elementos de la cola segun el alcance: failed, done o all y devuelve la cola actualizada
    scope = str(request.args.get("scope", "all")).strip().lower()
    queue = read_json(QUEUE_FILE)

    if scope in ("failed", "error"):
        updated = [item for item in queue if item.get("status") != "error"]
    elif scope == "done":
        updated = [item for item in queue if item.get("status") != "done"]
    elif scope == "all":
        updated = []
    else:
        return jsonify({"error": "scope invalido (usa failed, done o all)"}), 400

    write_json(QUEUE_FILE, updated)
    return jsonify(updated), 200


if __name__ == "__main__":
    ensure_storage()
    # servidor local escuchando solo en localhost
    print("barbiplayer escuchando en http://127.0.0.1:5000")
    app.run(host="127.0.0.1", port=5000, debug=False)
