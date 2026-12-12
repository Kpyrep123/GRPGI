"""Battle stream checks against a disposable PocketBase instance."""
import hashlib
import json
import os
import subprocess
import time
import tempfile
import shutil
import urllib.error
import urllib.request

base = os.environ.get("BATTLE_TEST_URL", "http://127.0.0.1:40932")
pb = os.path.abspath(os.environ["POCKETBASE_BIN"])
fixture = tempfile.TemporaryDirectory(prefix="grpgi-battle-test-")
data_dir = os.path.join(fixture.name, "pb_data")
migrations = os.path.join(fixture.name, "pb_migrations")
test_hooks = os.path.join(fixture.name, "pb_hooks")
empty_hooks = os.path.join(fixture.name, "empty")
for folder in (data_dir, migrations, test_hooks, empty_hooks):
    os.makedirs(folder)
shutil.copy("tests/fixtures/player-auth-v212-seed.js", os.path.join(migrations, "1793923100_fixture.js"))
log = open(os.path.join(fixture.name, "battle-test.log"), "w")
def migrate(hooks):
    result = subprocess.run([pb, "migrate", "up", "--dir=" + data_dir,
        "--hooksDir=" + hooks, "--migrationsDir=" + migrations], stdout=log, stderr=subprocess.STDOUT)
    log.flush()
    if result.returncode or "Error: failed" in open(log.name).read():
        raise AssertionError("Fixture migration failed. Inspect " + log.name)
migrate(empty_hooks)
shutil.copy("pocketbase/pb_migrations/1793923200_player_auth_v212.js", migrations)
for name in ("grpgi_auth_v212.js", "grpgi_auth_v212.pb.js", "item-instances-v215.js", "grpgi_battle_live.js", "grpgi_battle_live.pb.js"):
    shutil.copy(os.path.join("pocketbase/pb_hooks", name), test_hooks)
migrate(test_hooks)
process = subprocess.Popen([pb, "serve", "--http=127.0.0.1:40932",
    "--dir=" + data_dir, "--hooksDir=" + test_hooks, "--migrationsDir=" + migrations],
    stdout=log, stderr=subprocess.STDOUT)

def call(action, body=None, token="", query=""):
    url = base + "/api/grpgi/auth-v212/" + action + query
    return request(url, body, token)

def request(url, body=None, token="", method=None):
    headers = {"Content-Type": "application/json", "X-GRPGI-Session": token}
    req = urllib.request.Request(url, None if body is None else json.dumps(body).encode(),
        headers, method=method or ("GET" if body is None else "POST"))
    try:
        with urllib.request.urlopen(req) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        return error.code, json.load(error)

def login(player, password):
    status, response = call("login", {"campaignId": "main", "playerId": player, "password": password})
    assert status == 200, response
    return response["token"]

try:
    for _ in range(80):
        try:
            urllib.request.urlopen(base + "/api/health")
            break
        except (OSError, urllib.error.URLError):
            time.sleep(.1)
    dm = login("gm", "dm-secret-123")
    player = login("p", "1234")
    stream = "live-battle-fixture-1234567"
    image = "data:image/png;base64,iVBORw0KGgo="
    key = hashlib.sha256(image.encode()).hexdigest()

    def battle(route, body, token=player):
        return call("battle-live/" + route, {"campaign": "main", **body}, token)

    def publish(seq, **fields):
        frame = {"scene": {"id": "test", "width": 24, "height": 20}, "runtime": {"round": seq, "tokens": []}, "media": [key]}
        default = {"stream": stream, "seq": seq, "frame": frame}
        return battle("publish", {**default, **fields}, dm)

    assert battle("pull", {}, "")[0] == 401
    assert battle("pull", {}) == (200, {"ok": True, "active": False})
    assert battle("pull", {"campaign": "private"})[0] == 403
    assert battle("publish", {"stream": stream, "seq": 1})[0] == 403
    assert publish(1, start=True, media={key: image + "x"})[0] == 400
    assert publish(1, start=True, media={key: image}) == (200, {"ok": True, "seq": 1})
    status, initial = battle("pull", {})
    assert status == 200 and initial["reset"] and [row["seq"] for row in initial["frames"]] == [1], initial
    assert battle("media", {"stream": stream + "-wrong", "hashes": [key]})[0] == 409
    assert battle("media", {"stream": stream, "hashes": [key]}) == (200, {"ok": True, "images": {key: image}})
    assert publish(3)[0] == 409
    assert publish(2) == (200, {"ok": True, "seq": 2})
    assert publish(2) == (200, {"ok": True, "seq": 2})
    assert publish(3) == (200, {"ok": True, "seq": 3})
    status, steps = battle("pull", {"stream": stream, "since": 1})
    assert status == 200 and not steps["reset"] and [row["seq"] for row in steps["frames"]] == [2, 3], steps
    assert battle("pull", {"stream": stream, "since": 3})[1]["frames"] == []
    assert [row["seq"] for row in battle("pull", {})[1]["frames"]] == [3]
    assert publish(4, keepAlive=True) == (200, {"ok": True})
    assert publish(4, stop=True) == (200, {"ok": True, "seq": 4})
    assert battle("pull", {"stream": stream, "since": 3}) == (200, {"ok": True, "active": False})
    assert battle("media", {"stream": stream, "hashes": [key]})[0] == 409
    next_stream = stream + "-next"
    assert publish(1, stream=next_stream, start=True, media={key: image})[0] == 200
    assert publish(1, start=True, media={key: image})[0] == 409
    assert battle("pull", {"stream": stream, "since": 3})[1]["stream"] == next_stream
    print("PASS battle publication, campaign access, ordered delivery, deduplication, media and stop")
except Exception:
    log.flush()
    print('\n'.join(open(log.name).read().splitlines()[-20:]))
    raise
finally:
    process.terminate()
    process.wait()
    log.close()
