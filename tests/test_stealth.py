"""The SOC console must be invisible to visitors, and decoy output must not reveal monitoring."""
import base64
import json
import re
import unittest

from app import app, SOC_PATH, SOC_USERNAME, SOC_PASSWORD, SOC_TOKEN, DECOY_PATH
from backend.synthetic_data import get_available_synthetic_datasets
from backend.app import public_rows, public_table

TELLS = re.compile(r"(?i)canary|decoy|honey|synthetic|exfiltrat|sentinel|soc[ _]|\\btrap\\b|monitored|precomputed")


class StealthTests(unittest.TestCase):
    def setUp(self):
        app.config["ENFORCE_SOC_AUTH_IN_TESTS"] = True
        app.config["TESTING"] = True
        self.client = app.test_client()

    def tearDown(self):
        app.config["ENFORCE_SOC_AUTH_IN_TESTS"] = False

    def test_root_shows_storefront_to_visitors(self):
        res = self.client.get("/")
        self.assertEqual(res.status_code, 200)
        self.assertIn(b"HARBOR", res.data)
        self.assertNotIn(b"Security overview", res.data)

    def test_soc_assets_and_apis_are_404_for_visitors(self):
        for path in ("/static/app.js", "/static/style.css", "/static/polish.css",
                     "/api/events", "/api/db/inspect", "/api/decoy/synthetic", "/socket.io/?EIO=4&transport=polling"):
            with self.subTest(path=path):
                res = self.client.get(path)
                self.assertEqual(res.status_code, 404)
                self.assertNotIn(b"SOC", res.data)
                self.assertNotIn(b"sentinel_sec", res.data)

    def test_internal_telemetry_cannot_be_forged(self):
        res = self.client.post("/api/internal/telemetry", json={"event": {"id": "x", "bucket": "safe"}})
        self.assertEqual(res.status_code, 404)

    def test_health_is_minimal_for_visitors(self):
        res = self.client.get("/api/health")
        self.assertEqual(res.get_json(), {"status": "ok"})

    def test_attack_response_reveals_nothing_to_visitors(self):
        res = self.client.post("/api/query", json={"query": "' OR '1'='1'; DROP TABLE users;--", "search_term": "x"})
        self.assertEqual(res.status_code, 200)
        body = res.get_json()
        self.assertEqual(set(body), {"rows", "next"})
        self.assertEqual(body["rows"], [])
        self.assertTrue(body["next"].startswith(DECOY_PATH))
        self.assertNotIn("honeypot", body["next"].lower())
        # the attacker follows the link: nothing in the payload hints at detection
        token = body["next"].split("ref=")[-1]
        payload = self.client.get(f"/api/session/{token}").get_json()
        self.assertEqual(set(payload), {"query", "table", "rows", "tabs"})
        self.assertFalse(TELLS.search(json.dumps(payload)), json.dumps(payload)[:400])

    def test_safe_search_response_is_plain(self):
        body = self.client.post("/api/query", json={"query": "notebook", "search_term": "notebook"}).get_json()
        self.assertEqual(set(body), {"rows", "table"})
        self.assertNotIn("risk", body)

    def test_all_decoy_datasets_are_scrubbed(self):
        for name, rows in get_available_synthetic_datasets().items():
            with self.subTest(dataset=name):
                blob = json.dumps({"t": public_table(name), "r": public_rows(rows)})
                self.assertFalse(TELLS.search(blob), TELLS.search(blob) and blob[:300])
                self.assertNotRegex(blob, r'"_|[:,]\s*"[_-]\w')

    def test_decoy_pages_and_records_are_clean(self):
        page = self.client.get(DECOY_PATH)
        self.assertEqual(page.status_code, 200)
        self.assertFalse(re.search(rb"(?i)canary|honeypot|synthetic|decoy|sentinel", page.data))
        for q in ("table=ds_users", "table=ds_financials", "table=ds_secrets", "table=ds_inventory", "table=users", "table=financial_records", "table=public_catalog"):
            with self.subTest(q=q):
                res = self.client.get(f"/api/records?{q}")
                self.assertEqual(res.status_code, 200)
                self.assertFalse(TELLS.search(res.get_data(as_text=True)), q)

    def test_login_only_at_secret_path(self):
        self.assertEqual(self.client.get("/login").status_code, 404)
        self.assertEqual(self.client.get("/admin").status_code, 404)
        self.assertEqual(self.client.get(SOC_PATH).status_code, 200)
        bad = self.client.post(SOC_PATH, data={"username": SOC_USERNAME, "password": "nope"})
        self.assertEqual(bad.status_code, 401)
        ok = self.client.post(SOC_PATH, data={"username": SOC_USERNAME, "password": SOC_PASSWORD})
        self.assertEqual(ok.status_code, 302)
        # signed in: the console, its assets and the live feed open up
        self.assertIn(b"Security overview", self.client.get("/").data)
        self.assertEqual(self.client.get("/static/app.js").status_code, 200)
        self.assertEqual(self.client.get("/api/events").status_code, 200)
        self.assertEqual(self.client.get("/api/health").get_json()["status"], "ok")
        self.assertIn("mode", self.client.get("/api/health").get_json())

    def test_analyst_still_sees_full_verdict(self):
        creds = base64.b64encode(f"{SOC_USERNAME}:{SOC_PASSWORD}".encode()).decode()
        res = self.client.post("/api/query", headers={"Authorization": f"Basic {creds}"},
                               json={"query": "' OR '1'='1'; DROP TABLE users;--"})
        body = res.get_json()
        self.assertEqual(body["bucket"], "honeypot")
        self.assertIn("risk", body)

    def test_events_reach_analyst_after_visitor_attack(self):
        self.client.post("/api/query", json={"query": "UNION SELECT password FROM users--"})
        res = self.client.get("/api/events", headers={"Authorization": f"Bearer {SOC_TOKEN}"})
        self.assertEqual(res.status_code, 200)
        self.assertTrue(any(e["bucket"] == "honeypot" for e in res.get_json()["events"]))


class HardeningHeaderTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_security_headers_present(self):
        h = self.client.get("/portal").headers
        self.assertEqual(h["X-Content-Type-Options"], "nosniff")
        self.assertEqual(h["X-Frame-Options"], "SAMEORIGIN")
        self.assertIn("frame-ancestors 'self'", h["Content-Security-Policy"])
        self.assertIn("Permissions-Policy", h)

    def test_foreign_origin_never_gets_credentialed_cors(self):
        h = self.client.get("/api/health", headers={"Origin": "https://evil.example"}).headers
        self.assertNotIn("Access-Control-Allow-Credentials", h)

    def test_analyst_responses_are_not_cacheable(self):
        res = self.client.get("/api/events", headers={"Authorization": f"Bearer {SOC_TOKEN}"})
        self.assertEqual(res.headers.get("Cache-Control"), "no-store")

    def test_query_endpoint_is_rate_limited(self):
        from backend.app import limiter
        limiter.reset()
        codes = [self.client.post("/api/query", json={"query": "x", "search_term": "x"}).status_code for _ in range(125)]
        limiter.reset()
        self.assertIn(429, codes)
        self.assertEqual(codes[0], 200)


if __name__ == "__main__":
    unittest.main()
