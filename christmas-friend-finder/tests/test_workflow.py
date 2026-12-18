"""End-to-end and concurrency test suite for Christmas Friend Finder."""

from concurrent.futures import ThreadPoolExecutor
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from app import create_app
from config import Config
import db


TEST_PARTICIPANTS = ["Ashtami", "Anju", "Rahul", "Arjun", "Meera"]


class ChristmasFriendWorkflowTests(unittest.TestCase):
    """Verify login, wheel exclusion, atomic spins, persistence, and concurrency."""

    def setUp(self):
        db.init_db(seed_defaults=True)
        db.reset_event(TEST_PARTICIPANTS)
        self.app = create_app(init_database=False)
        self.app.testing = True

    def tearDown(self):
        # Restore the production participant list cleanly after tests.
        db.reset_event(Config.DEFAULT_PARTICIPANTS)

    def test_login_validation_and_temporary_self_exclusion(self):
        client = self.app.test_client()

        # Empty name rejected
        res_empty = client.post("/api/login", json={"name": "   "})
        self.assertEqual(res_empty.status_code, 400)

        # Unregistered name rejected
        res_unknown = client.post("/api/login", json={"name": "Grinch"})
        self.assertEqual(res_unknown.status_code, 404)

        # Case-insensitive & trimmed login succeeds
        res_ok = client.post("/api/login", json={"name": "  ashtami  "})
        self.assertEqual(res_ok.status_code, 200)
        self.assertEqual(res_ok.get_json()["participant_name"], "Ashtami")

        # Wheel data returns only count (4 = excluding Ashtami) and leaks zero other names
        wheel_res = client.get("/api/wheel-data")
        self.assertEqual(wheel_res.status_code, 200)
        wheel_json = wheel_res.get_json()
        self.assertEqual(wheel_json["available_count"], 4)
        self.assertNotIn("available", wheel_json)
        wheel_text = wheel_res.get_data(as_text=True)
        for other in ["Anju", "Rahul", "Arjun", "Meera"]:
            self.assertNotIn(other, wheel_text)

        # /wheel HTML page source also leaks zero remaining participant names
        wheel_html = client.get("/wheel").get_data(as_text=True)
        for other in ["Anju", "Rahul", "Arjun", "Meera"]:
            self.assertNotIn(other, wheel_html)

        # Ashtami was NEVER deleted from the Participants table
        all_rows = db.list_participants_status()
        self.assertEqual(len(all_rows), 5)
        self.assertTrue(any(r["participant_name"] == "Ashtami" for r in all_rows))

    def test_full_five_participant_draw_persistence_and_guards(self):
        participants = list(TEST_PARTICIPANTS)
        chosen_receivers = set()
        assignments = {}

        for idx, giver in enumerate(participants):
            client = self.app.test_client()
            login_res = client.post("/api/login", json={"name": giver})
            self.assertEqual(login_res.status_code, 200, f"Login failed for {giver}")

            # Verify wheel count excludes giver and already-assigned receivers, without leaking names
            wheel_res = client.get("/api/wheel-data")
            self.assertEqual(wheel_res.status_code, 200)
            expected_count = len(participants) - len(chosen_receivers) - (0 if giver in chosen_receivers else 1)
            self.assertEqual(wheel_res.get_json()["available_count"], expected_count)

            # Spin the wheel
            spin_res = client.post("/api/spin")
            self.assertEqual(spin_res.status_code, 200, f"Spin failed for {giver}")
            spin_data = spin_res.get_json()
            receiver = spin_data["receiver_name"]

            self.assertNotEqual(giver, receiver)
            self.assertNotIn(receiver, chosen_receivers)
            chosen_receivers.add(receiver)
            assignments[giver] = receiver

            # Verify DB immediately removed receiver from available pool and marked giver drawn
            receiver_row = db.get_participant_by_name(receiver)
            giver_row = db.get_participant_by_name(giver)
            self.assertFalse(bool(receiver_row["is_available"]))
            self.assertTrue(bool(giver_row["has_drawn"]))

            # Refreshing /wheel redirects to /result; cannot spin again
            refresh_wheel = client.get("/wheel", follow_redirects=False)
            self.assertEqual(refresh_wheel.status_code, 302)
            self.assertIn("/result", refresh_wheel.headers["Location"])

            second_spin = client.post("/api/spin")
            self.assertEqual(second_spin.status_code, 409)

            # Result page reveals the exact assigned friend
            result_page = client.get("/result")
            self.assertEqual(result_page.status_code, 200)
            html = result_page.get_data(as_text=True)
            self.assertIn(receiver.upper(), html)
            self.assertIn("Make their Christmas special!", html)

            # Refreshing /result still shows the same friend
            result_refresh = client.get("/result")
            self.assertEqual(result_refresh.status_code, 200)
            self.assertIn(receiver.upper(), result_refresh.get_data(as_text=True))

            # Clicking "Done & Pass the Device" locks the device on /completed
            done_res = client.post("/complete", follow_redirects=False)
            self.assertEqual(done_res.status_code, 302)
            self.assertIn("/completed", done_res.headers["Location"])

            completed_page = client.get("/completed")
            self.assertEqual(completed_page.status_code, 200)
            completed_html = completed_page.get_data(as_text=True)
            self.assertIn("Your turn is complete!", completed_html)
            self.assertIn("Please pass the device to the organizer.", completed_html)
            self.assertNotIn(receiver.upper(), completed_html)
            self.assertNotIn('id="login-form"', completed_html)
            self.assertNotIn('id="spin-btn"', completed_html)
            self.assertNotIn('href="/"', completed_html)

            # Refreshing or trying to navigate back to /, /wheel, /result, or /logout stays on /completed
            for path in ("/", "/wheel", "/result", "/logout", "/completed"):
                resp = client.get(path, follow_redirects=False)
                if path == "/completed":
                    self.assertEqual(resp.status_code, 200)
                else:
                    self.assertEqual(resp.status_code, 302, f"{path} did not redirect")
                    self.assertIn("/completed", resp.headers["Location"])

            # API endpoints also enforce the device completion lock
            locked_login = client.post("/api/login", json={"name": giver})
            self.assertEqual(locked_login.status_code, 403)
            self.assertTrue(locked_login.get_json().get("device_locked"))
            locked_wheel = client.get("/api/wheel-data")
            self.assertEqual(locked_wheel.status_code, 409)
            self.assertTrue(locked_wheel.get_json().get("device_locked"))
            locked_spin = client.post("/api/spin")
            self.assertEqual(locked_spin.status_code, 409)
            self.assertTrue(locked_spin.get_json().get("device_locked"))

            # Unauthenticated /organizer hides the Back to Login link while locked and rejects reset-device
            org_locked_html = client.get("/organizer").get_data(as_text=True)
            self.assertNotIn("Back to Login", org_locked_html)
            unauth_reset = client.post("/api/organizer/reset-device")
            self.assertEqual(unauth_reset.status_code, 403)

            # Organizer authenticates and resets ONLY the device session (DB untouched)
            org_auth = client.post("/api/organizer/auth", json={"pin": Config.ORGANIZER_PIN})
            self.assertEqual(org_auth.status_code, 200)
            reset_device = client.post("/api/organizer/reset-device")
            self.assertEqual(reset_device.status_code, 200)
            self.assertEqual(reset_device.get_json()["redirect"], "/")

            # Organizer panel is automatically locked again after device reset
            org_after = client.post("/api/organizer/participants", json={"name": "Sneaky"})
            self.assertEqual(org_after.status_code, 403)

            # DB records were NOT altered by device reset
            self.assertTrue(bool(db.get_participant_by_name(giver)["has_drawn"]))
            self.assertFalse(bool(db.get_participant_by_name(receiver)["is_available"]))

            # Login screen is accessible again for the next participant, but giver still cannot redraw
            self.assertEqual(client.get("/").status_code, 200)
            relogin = client.post("/api/login", json={"name": giver})
            self.assertEqual(relogin.status_code, 403)

            # Visiting /result after device reset is blocked (redirects to login)
            sneak_result = client.get("/result", follow_redirects=False)
            self.assertEqual(sneak_result.status_code, 302)
            self.assertEqual(sneak_result.headers["Location"], "/")

            # Remaining participants check
            if idx < len(participants) - 1:
                next_name = participants[idx + 1]
                # Even if giver hasn't been picked yet, they can't log in,
                # whereas remaining participants who HAVE been picked as receivers CAN still log in as givers!
                self.assertEqual(len(assignments), idx + 1)

        # Verify complete derangement (bijection with no fixed points)
        self.assertEqual(len(assignments), 5)
        self.assertEqual(set(assignments.keys()), set(participants))
        self.assertEqual(set(assignments.values()), set(participants))

        # Simulate website close & reopen with a brand new Flask app instance
        reopened_app = create_app(init_database=True)
        reopened_app.testing = True
        new_client = reopened_app.test_client()
        for giver in participants:
            res = new_client.post("/api/login", json={"name": giver})
            self.assertEqual(res.status_code, 403)

    def test_duplicate_participant_prevention_in_organizer(self):
        client = self.app.test_client()
        auth_res = client.post("/api/organizer/auth", json={"pin": Config.ORGANIZER_PIN})
        self.assertEqual(auth_res.status_code, 200)

        dup_res = client.post("/api/organizer/participants", json={"name": "  ASHTAMI "})
        self.assertEqual(dup_res.status_code, 409)

        add_res = client.post("/api/organizer/participants", json={"name": "Priya"})
        self.assertEqual(add_res.status_code, 201)

    def test_simultaneous_spins_across_all_participants(self):
        participants = ["Ashtami", "Anju", "Rahul", "Arjun", "Meera"]
        clients = []
        for name in participants:
            c = self.app.test_client()
            res = c.post("/api/login", json={"name": name})
            self.assertEqual(res.status_code, 200)
            clients.append((name, c))

        def do_spin(item):
            name, c = item
            resp = c.post("/api/spin")
            return name, resp.status_code, resp.get_json()

        with ThreadPoolExecutor(max_workers=5) as pool:
            results = list(pool.map(do_spin, clients))

        receivers = []
        for name, status, data in results:
            self.assertEqual(status, 200, f"Concurrent spin failed for {name}: {data}")
            self.assertNotEqual(name, data["receiver_name"])
            receivers.append(data["receiver_name"])

        # Every participant received a unique Christmas friend
        self.assertEqual(len(set(receivers)), 5)
        self.assertEqual(set(receivers), set(participants))

    def test_simultaneous_double_spin_same_participant(self):
        c1 = self.app.test_client()
        res = c1.post("/api/login", json={"name": "Ashtami"})
        self.assertEqual(res.status_code, 200)

        # Clone session cookie into a second client to simulate two tabs spinning simultaneously
        c2 = self.app.test_client()
        with c1.session_transaction() as s1:
            pid = s1["participant_id"]
            pname = s1["participant_name"]
        with c2.session_transaction() as s2:
            s2["participant_id"] = pid
            s2["participant_name"] = pname

        def spin_client(c):
            r = c.post("/api/spin")
            return r.status_code, r.get_json()

        with ThreadPoolExecutor(max_workers=2) as pool:
            r1, r2 = list(pool.map(spin_client, [c1, c2]))

        statuses = sorted([r1[0], r2[0]])
        self.assertEqual(statuses, [200, 409])

    def test_logout_cannot_bypass_completion_lock(self):
        client = self.app.test_client()
        self.assertEqual(client.post("/api/login", json={"name": "Ashtami"}).status_code, 200)
        self.assertEqual(client.post("/api/spin").status_code, 200)

        # Direct GET/POST /logout after spinning must lock the device onto /completed
        resp_get = client.get("/logout", follow_redirects=False)
        self.assertEqual(resp_get.status_code, 302)
        self.assertIn("/completed", resp_get.headers["Location"])

        resp_post = client.post("/logout", follow_redirects=False)
        self.assertEqual(resp_post.status_code, 302)
        self.assertIn("/completed", resp_post.headers["Location"])

        # Login screen stays blocked until organizer resets the device
        self.assertEqual(client.get("/", follow_redirects=False).status_code, 302)
        self.assertIn("/completed", client.get("/", follow_redirects=False).headers["Location"])

    def test_pre_spin_switch_user_still_works(self):
        client = self.app.test_client()
        self.assertEqual(client.post("/api/login", json={"name": "Ashtami"}).status_code, 200)
        # Before spinning, switching user returns to login cleanly
        resp = client.get("/logout", follow_redirects=False)
        self.assertEqual(resp.status_code, 302)
        self.assertEqual(resp.headers["Location"], "/")
        self.assertEqual(client.get("/").status_code, 200)


if __name__ == "__main__":
    unittest.main(verbosity=2)
