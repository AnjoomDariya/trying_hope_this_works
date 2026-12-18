"""Flask web application for Christmas Friend Finder."""

import os
import threading

from flask import (
    Flask,
    jsonify,
    redirect,
    render_template,
    request,
    session,
    url_for,
)
from werkzeug.middleware.proxy_fix import ProxyFix

from config import BASE_DIR, Config
import db


def create_app(init_database: bool = False) -> Flask:
    """Application factory for Christmas Friend Finder (Vercel + Neon PostgreSQL)."""
    app = Flask(
        __name__,
        template_folder=os.path.join(BASE_DIR, "templates"),
        static_folder=os.path.join(BASE_DIR, "static"),
    )
    app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1, x_proto=1, x_host=1)
    app.config.from_object(Config)
    app.config.update(
        SESSION_COOKIE_HTTPONLY=True,
        SESSION_COOKIE_SAMESITE="Lax",
        SESSION_COOKIE_SECURE=Config.IS_PRODUCTION,
    )

    init_state = {"done": False}
    init_lock = threading.Lock()

    def ensure_db_ready() -> None:
        """Lazily initialize Neon PostgreSQL schema once per serverless instance."""
        if init_state["done"]:
            return
        with init_lock:
            if not init_state["done"]:
                db.init_db(seed_defaults=True)
                init_state["done"] = True

    if init_database:
        ensure_db_ready()

    @app.before_request
    def lazy_init_database():
        if request.path.startswith("/static/") or request.path == "/health":
            return None
        try:
            ensure_db_ready()
        except Exception:
            if request.path.startswith("/api/"):
                return (
                    jsonify(
                        {
                            "ok": False,
                            "error": (
                                "Unable to connect to the Christmas Friend database right now. "
                                "Please try again in a moment."
                            ),
                        }
                    ),
                    503,
                )
            return (
                "Database temporarily unavailable. Please refresh in a few seconds.",
                503,
            )
        return None

    @app.route("/health", methods=["GET"])
    def health_check():
        """Lightweight healthcheck endpoint for Vercel deployments."""
        if db.check_db_health():
            return jsonify({"ok": True, "database": "connected"}), 200
        return jsonify({"ok": False, "database": "unreachable"}), 503

    @app.after_request
    def add_no_cache_headers(response):
        """Prevent stale browser caching across login, wheel, and result pages."""
        if not request.path.startswith("/static/"):
            response.headers["Cache-Control"] = (
                "no-store, no-cache, must-revalidate, max-age=0"
            )
            response.headers["Pragma"] = "no-cache"
            response.headers["Expires"] = "0"
        return response

    def _is_device_locked_complete() -> bool:
        """Return True when this device's session is locked after a verified completed turn."""
        if not session.get("device_locked_complete"):
            return False
        completed_pid = session.get("completed_giver_id")
        if completed_pid is None:
            return False
        participant = db.get_participant_by_id(completed_pid)
        if participant is None:
            session.pop("device_locked_complete", None)
            session.pop("completed_giver_id", None)
            return False
        if (
            participant["has_drawn"]
            or db.get_assignment_for_giver(completed_pid) is not None
        ):
            return True
        session.pop("device_locked_complete", None)
        session.pop("completed_giver_id", None)
        return False

    def _clear_participant_session() -> None:
        """Clear current device participant session and lock state without altering DB records."""
        session.pop("participant_id", None)
        session.pop("participant_name", None)
        session.pop("device_locked_complete", None)
        session.pop("completed_giver_id", None)

    def _lock_device_complete(participant_id: int) -> None:
        """Lock this device onto the completion screen for a completed participant."""
        session.pop("participant_id", None)
        session.pop("participant_name", None)
        session["device_locked_complete"] = True
        session["completed_giver_id"] = participant_id

    @app.route("/", methods=["GET"])
    def login_page():
        if _is_device_locked_complete():
            return redirect(url_for("completed_page"))

        pid = session.get("participant_id")
        if pid is not None:
            participant = db.get_participant_by_id(pid)
            if participant is not None:
                if participant["has_drawn"] or db.get_assignment_for_giver(pid):
                    return redirect(url_for("result_page"))
                return redirect(url_for("wheel_page"))
            _clear_participant_session()

        status_list = db.list_participants_status()
        total_count = len(status_list)
        remaining_count = sum(1 for p in status_list if not p["has_drawn"])
        return render_template(
            "login.html",
            total_count=total_count,
            remaining_count=remaining_count,
        )

    @app.route("/api/login", methods=["POST"])
    def api_login():
        if _is_device_locked_complete():
            return (
                jsonify(
                    {
                        "ok": False,
                        "device_locked": True,
                        "redirect": url_for("completed_page"),
                        "error": (
                            "Your turn is complete! "
                            "Please pass the device to the organizer."
                        ),
                    }
                ),
                403,
            )

        payload = request.get_json(silent=True) or {}
        raw_name = payload.get("name", "")
        clean_name = db.normalize_name(raw_name)

        if not clean_name:
            return (
                jsonify(
                    {
                        "ok": False,
                        "error": "Please enter your registered name to unwrap the wheel!",
                    }
                ),
                400,
            )

        participant = db.get_participant_by_name(clean_name)
        if participant is None:
            return (
                jsonify(
                    {
                        "ok": False,
                        "error": (
                            f'We could not find "{clean_name}" on the Christmas guest list. '
                            "Please check your spelling or ask the organizer."
                        ),
                    }
                ),
                404,
            )

        pid = participant["participant_id"]
        if participant["has_drawn"] or db.get_assignment_for_giver(pid) is not None:
            return (
                jsonify(
                    {
                        "ok": False,
                        "error": (
                            f"Ho ho hold on! {participant['participant_name']} has already "
                            "drawn a Christmas Friend and cannot participate again."
                        ),
                    }
                ),
                403,
            )

        available = db.get_available_participants_for(pid)
        if not available:
            return (
                jsonify(
                    {
                        "ok": False,
                        "error": (
                            "All eligible Christmas Friends have already been assigned! "
                            "Please contact the organizer."
                        ),
                    }
                ),
                409,
            )

        session["participant_id"] = pid
        session["participant_name"] = participant["participant_name"]

        return jsonify(
            {
                "ok": True,
                "participant_id": pid,
                "participant_name": participant["participant_name"],
                "redirect": url_for("wheel_page"),
            }
        )

    @app.route("/wheel", methods=["GET"])
    def wheel_page():
        if _is_device_locked_complete():
            return redirect(url_for("completed_page"))

        pid = session.get("participant_id")
        if pid is None:
            return redirect(url_for("login_page"))

        participant = db.get_participant_by_id(pid)
        if participant is None:
            _clear_participant_session()
            return redirect(url_for("login_page"))

        if participant["has_drawn"] or db.get_assignment_for_giver(pid) is not None:
            return redirect(url_for("result_page"))

        available = db.get_available_participants_for(pid)
        return render_template(
            "wheel.html",
            participant=participant,
            available_count=len(available),
        )

    @app.route("/api/wheel-data", methods=["GET"])
    def api_wheel_data():
        if _is_device_locked_complete():
            return (
                jsonify(
                    {
                        "ok": False,
                        "already_drawn": True,
                        "device_locked": True,
                        "redirect": url_for("completed_page"),
                        "error": (
                            "Your turn is complete! "
                            "Please pass the device to the organizer."
                        ),
                    }
                ),
                409,
            )

        pid = session.get("participant_id")
        if pid is None:
            return jsonify({"ok": False, "error": "Not logged in."}), 401

        participant = db.get_participant_by_id(pid)
        if participant is None:
            _clear_participant_session()
            return jsonify({"ok": False, "error": "Participant not found."}), 401

        if participant["has_drawn"] or db.get_assignment_for_giver(pid) is not None:
            return (
                jsonify(
                    {
                        "ok": False,
                        "already_drawn": True,
                        "redirect": url_for("result_page"),
                        "error": "You have already drawn your Christmas Friend.",
                    }
                ),
                409,
            )

        available = db.get_available_participants_for(pid)
        return jsonify(
            {
                "ok": True,
                "participant": {
                    "participant_id": participant["participant_id"],
                    "participant_name": participant["participant_name"],
                },
                "available_count": len(available),
            }
        )

    @app.route("/api/spin", methods=["POST"])
    def api_spin():
        if _is_device_locked_complete():
            return (
                jsonify(
                    {
                        "ok": False,
                        "already_drawn": True,
                        "device_locked": True,
                        "redirect": url_for("completed_page"),
                        "error": (
                            "Your turn is complete! "
                            "Please pass the device to the organizer."
                        ),
                    }
                ),
                409,
            )

        pid = session.get("participant_id")
        if pid is None:
            return (
                jsonify(
                    {
                        "ok": False,
                        "error": "Your session expired. Please log in again.",
                        "redirect": url_for("login_page"),
                    }
                ),
                401,
            )

        try:
            assignment = db.perform_atomic_spin(pid)
        except db.AssignmentError as err:
            payload = {
                "ok": False,
                "error": err.message,
                "code": err.code,
            }
            if err.code == "already_drawn":
                payload["already_drawn"] = True
                payload["redirect"] = url_for("result_page")
            return jsonify(payload), err.status_code

        return jsonify(
            {
                "ok": True,
                "giver_id": assignment["giver_id"],
                "giver_name": assignment["giver_name"],
                "receiver_id": assignment["receiver_id"],
                "receiver_name": assignment["receiver_name"],
                "redirect": url_for("result_page"),
            }
        )

    @app.route("/result", methods=["GET"])
    def result_page():
        if _is_device_locked_complete():
            return redirect(url_for("completed_page"))

        pid = session.get("participant_id")
        if pid is None:
            return redirect(url_for("login_page"))

        participant = db.get_participant_by_id(pid)
        if participant is None:
            _clear_participant_session()
            return redirect(url_for("login_page"))

        assignment = db.get_assignment_for_giver(pid)
        if assignment is None:
            return redirect(url_for("wheel_page"))

        return render_template(
            "result.html",
            giver_name=assignment["giver_name"],
            receiver_name=assignment["receiver_name"],
            assigned_at=assignment["assigned_at"],
        )

    @app.route("/complete", methods=["POST"])
    def complete_turn():
        """Lock this device onto the dedicated completion screen after verifying draw in DB."""
        if _is_device_locked_complete():
            return redirect(url_for("completed_page"))

        pid = session.get("participant_id")
        if pid is None:
            return redirect(url_for("login_page"))

        participant = db.get_participant_by_id(pid)
        if participant is None:
            _clear_participant_session()
            return redirect(url_for("login_page"))

        if not (
            participant["has_drawn"] or db.get_assignment_for_giver(pid) is not None
        ):
            return redirect(url_for("wheel_page"))

        _lock_device_complete(pid)
        return redirect(url_for("completed_page"))

    @app.route("/completed", methods=["GET"])
    def completed_page():
        """Dedicated completion screen shown until the organizer resets the device."""
        if not _is_device_locked_complete():
            pid = session.get("participant_id")
            if pid is not None:
                participant = db.get_participant_by_id(pid)
                if participant is not None:
                    if (
                        participant["has_drawn"]
                        or db.get_assignment_for_giver(pid) is not None
                    ):
                        return redirect(url_for("result_page"))
                    return redirect(url_for("wheel_page"))
                _clear_participant_session()
            return redirect(url_for("login_page"))

        return render_template("completed.html")

    @app.route("/logout", methods=["GET", "POST"])
    def logout():
        if _is_device_locked_complete():
            return redirect(url_for("completed_page"))

        pid = session.get("participant_id")
        if pid is not None:
            participant = db.get_participant_by_id(pid)
            if participant is not None and (
                participant["has_drawn"] or db.get_assignment_for_giver(pid) is not None
            ):
                _lock_device_complete(pid)
                return redirect(url_for("completed_page"))

        _clear_participant_session()
        return redirect(url_for("login_page"))

    # --- Organizer / Event Management (Never reveals giver->receiver pairings) ---

    @app.route("/organizer", methods=["GET"])
    def organizer_page():
        is_authed = bool(session.get("is_organizer"))
        device_locked = _is_device_locked_complete()
        participants = db.list_participants_status() if is_authed else []
        return render_template(
            "organizer.html",
            is_authed=is_authed,
            device_locked=device_locked,
            participants=participants,
        )

    @app.route("/api/organizer/auth", methods=["POST"])
    def api_organizer_auth():
        if not Config.ORGANIZER_PIN:
            return (
                jsonify(
                    {
                        "ok": False,
                        "error": "Organizer panel is disabled (ORGANIZER_PIN not configured).",
                    }
                ),
                503,
            )
        payload = request.get_json(silent=True) or {}
        pin = (payload.get("pin") or "").strip()
        if pin != Config.ORGANIZER_PIN:
            return jsonify({"ok": False, "error": "Invalid organizer passcode."}), 403
        session["is_organizer"] = True
        return jsonify({"ok": True})

    @app.route("/api/organizer/logout", methods=["POST"])
    def api_organizer_logout():
        session.pop("is_organizer", None)
        return jsonify({"ok": True})

    @app.route("/api/organizer/participants", methods=["GET", "POST"])
    def api_organizer_participants():
        if not session.get("is_organizer"):
            return jsonify({"ok": False, "error": "Organizer access required."}), 403

        if request.method == "GET":
            return jsonify({"ok": True, "participants": db.list_participants_status()})

        payload = request.get_json(silent=True) or {}
        name = payload.get("name", "")
        try:
            created = db.add_participant(name)
        except db.AssignmentError as err:
            return jsonify({"ok": False, "error": err.message}), err.status_code
        return jsonify({"ok": True, "participant": created}), 201

    @app.route("/api/organizer/participants/<int:participant_id>", methods=["DELETE"])
    def api_organizer_delete_participant(participant_id: int):
        if not session.get("is_organizer"):
            return jsonify({"ok": False, "error": "Organizer access required."}), 403
        try:
            db.remove_participant(participant_id)
        except db.AssignmentError as err:
            return jsonify({"ok": False, "error": err.message}), err.status_code
        return jsonify({"ok": True})

    @app.route("/api/organizer/reset-device", methods=["POST"])
    def api_organizer_reset_device():
        """Clear current device session only; preserve all database assignments permanently."""
        if not session.get("is_organizer"):
            return jsonify({"ok": False, "error": "Organizer access required."}), 403
        _clear_participant_session()
        session.pop("is_organizer", None)
        return jsonify({"ok": True, "redirect": url_for("login_page")})

    @app.route("/api/organizer/reset", methods=["POST"])
    def api_organizer_reset():
        if not session.get("is_organizer"):
            return jsonify({"ok": False, "error": "Organizer access required."}), 403
        payload = request.get_json(silent=True) or {}
        names = payload.get("names")
        try:
            db.reset_event(participant_names=names)
        except db.AssignmentError as err:
            return jsonify({"ok": False, "error": err.message}), err.status_code
        _clear_participant_session()
        return jsonify({"ok": True})

    return app


app = create_app(init_database=False)

if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    host = "0.0.0.0" if os.environ.get("PORT") else "127.0.0.1"
    app.run(host=host, port=port, debug=False, threaded=True)
