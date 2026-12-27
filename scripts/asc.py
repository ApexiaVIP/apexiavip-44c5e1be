#!/usr/bin/env python3
"""
Ask App Store Connect what it has.

Built because checking whether a build had finished processing meant asking
somebody to go and look. The key itself never passes through here: it is read
from disk at the moment it is needed, used to sign a token that lasts twenty
minutes, and never printed.

Set up once:
  ~/.appstoreconnect/config.json          {"keyId": "...", "issuerId": "..."}
  ~/.appstoreconnect/private_keys/AuthKey_<keyId>.p8

Usage:
  python3 scripts/asc.py builds           recent builds and their state
  python3 scripts/asc.py versions         app store versions and theirs
  python3 scripts/asc.py submit 2.9 29 ios/release-notes/2.9.txt
                                        make the version, set the notes,
                                        attach the build, send it to review
"""
import json, sys, time, urllib.request, urllib.error
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

HOME = Path.home() / ".appstoreconnect"
CONFIG = HOME / "config.json"
BUNDLE_ID = "com.apexiavip.app"


def die(message: str, how: str = "") -> None:
    print(message)
    if how:
        print(how)
    sys.exit(1)


def token() -> str:
    if not CONFIG.exists():
        die(
            f"Not set up yet: {CONFIG} is missing.",
            'It needs {"keyId": "ABCD123456", "issuerId": "<uuid from App Store Connect>"}',
        )
    cfg = json.loads(CONFIG.read_text())
    key_id, issuer = cfg.get("keyId"), cfg.get("issuerId")
    if not key_id or not issuer:
        die(f"{CONFIG} needs both keyId and issuerId.")
    key_file = HOME / "private_keys" / f"AuthKey_{key_id}.p8"
    if not key_file.exists():
        die(f"The private key is missing: {key_file}", "Apple only lets it be downloaded once.")
    try:
        import jwt
    except ImportError:
        die("PyJWT is not installed.", "pip3 install pyjwt cryptography")
    now = int(time.time())
    return jwt.encode(
        {"iss": issuer, "iat": now, "exp": now + 20 * 60, "aud": "appstoreconnect-v1"},
        key_file.read_text(),
        algorithm="ES256",
        headers={"kid": key_id, "typ": "JWT"},
    )


def get(path: str) -> dict:
    req = urllib.request.Request(
        f"https://api.appstoreconnect.apple.com/v1/{path}",
        headers={"Authorization": f"Bearer {token()}"},
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", "replace")[:400]
        die(f"App Store Connect said {e.code}.", body)


def app_id() -> str:
    data = get(f"apps?filter[bundleId]={BUNDLE_ID}")
    if not data.get("data"):
        die(f"No app found for {BUNDLE_ID}.", "Does the key have access to this app?")
    return data["data"][0]["id"]


def uk(stamp: str) -> str:
    """Apple answers in Pacific time. Nobody here thinks in Pacific time."""
    if not stamp:
        return "?"
    try:
        when = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
        return when.astimezone(ZoneInfo("Europe/London")).strftime("%d %b %H:%M")
    except ValueError:
        return stamp


def builds() -> None:
    # The marketing version lives on a related resource rather than on the
    # build, so without including it every row reads as unknown
    data = get(
        f"builds?filter[app]={app_id()}&limit=10&sort=-uploadedDate"
        "&include=preReleaseVersion"
    )
    rows = data.get("data", [])
    if not rows:
        print("No builds at all.")
        return
    version_of = {
        inc["id"]: inc["attributes"].get("version", "?")
        for inc in data.get("included", [])
        if inc["type"] == "preReleaseVersions"
    }
    print(f"{'version':<10} {'build':<8} {'state':<14} uploaded (UK)")
    for b in rows:
        a = b["attributes"]
        rel = b.get("relationships", {}).get("preReleaseVersion", {}).get("data") or {}
        print(
            f"{version_of.get(rel.get('id'), '?'):<10} "
            f"{str(a.get('version')):<8} "
            f"{str(a.get('processingState')):<14} "
            f"{uk(a.get('uploadedDate'))}"
        )


def versions() -> None:
    data = get(f"apps/{app_id()}/appStoreVersions?limit=10")
    for v in data.get("data", []):
        a = v["attributes"]
        print(f"{a.get('versionString'):<10} {a.get('appStoreState')}")


def send(path: str, method: str, body: dict) -> dict:
    req = urllib.request.Request(
        f"https://api.appstoreconnect.apple.com/v1/{path}",
        data=json.dumps(body).encode(),
        method=method,
        headers={
            "Authorization": f"Bearer {token()}",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=40) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        detail = e.read().decode("utf-8", "replace")[:600]
        die(f"App Store Connect refused that ({e.code}).", detail)


# Apple only lets a version be edited while it is waiting to go out or has come
# back. Any other state means a submission is already in their queue, and
# changing it from here would either fail or quietly pull it out of review.
EDITABLE = {
    "PREPARE_FOR_SUBMISSION",
    "DEVELOPER_REJECTED",
    "REJECTED",
    "METADATA_REJECTED",
    "INVALID_BINARY",
}


def submit(version_string: str, build_number: str, notes_path: str) -> None:
    """
    Put a build in front of Apple.

    Uploading is not releasing. An upload only reaches TestFlight; the App
    Store also needs a version record, the notes, the build attached to it and
    a submission. That was four screens of clicking, and it was easy to stop
    after the upload believing the job was done. Every step here looks for what
    is already there before it makes anything, so running it twice is safe and
    a run that fails halfway can simply be run again.
    """
    app = app_id()
    notes = Path(notes_path).read_text().strip()
    if not notes:
        die(f"{notes_path} is empty.", "Apple shows these notes to every customer.")

    existing = [
        v
        for v in get(f"apps/{app}/appStoreVersions?limit=20").get("data", [])
        if v["attributes"]["versionString"] == version_string
    ]
    if existing:
        version = existing[0]
        state = version["attributes"]["appStoreState"]
        if state not in EDITABLE:
            die(f"Version {version_string} is {state}.", "It is already with Apple.")
        print(f"{version_string} already existed, {state}")
    else:
        version = send(
            "appStoreVersions",
            "POST",
            {
                "data": {
                    "type": "appStoreVersions",
                    "attributes": {
                        "platform": "IOS",
                        "versionString": version_string,
                        # Goes live the moment Apple clears it. A chauffeur
                        # waiting on a fix should not also wait on somebody
                        # remembering to press a button.
                        "releaseType": "AFTER_APPROVAL",
                    },
                    "relationships": {"app": {"data": {"type": "apps", "id": app}}},
                }
            },
        )["data"]
        print(f"created version {version_string}")
    vid = version["id"]

    # Written in whatever language the listing itself is in, so the notes are
    # never filed against a locale nobody reads.
    locale = get(f"apps/{app}")["data"]["attributes"]["primaryLocale"]
    mine = [
        loc
        for loc in get(f"appStoreVersions/{vid}/appStoreVersionLocalizations").get("data", [])
        if loc["attributes"]["locale"] == locale
    ]
    if mine:
        send(
            f"appStoreVersionLocalizations/{mine[0]['id']}",
            "PATCH",
            {
                "data": {
                    "type": "appStoreVersionLocalizations",
                    "id": mine[0]["id"],
                    "attributes": {"whatsNew": notes},
                }
            },
        )
    else:
        send(
            "appStoreVersionLocalizations",
            "POST",
            {
                "data": {
                    "type": "appStoreVersionLocalizations",
                    "attributes": {"locale": locale, "whatsNew": notes},
                    "relationships": {
                        "appStoreVersion": {"data": {"type": "appStoreVersions", "id": vid}}
                    },
                }
            },
        )
    print(f"notes set in {locale}")

    wanted = [
        b
        for b in get(f"builds?filter[app]={app}&limit=20&sort=-uploadedDate").get("data", [])
        if b["attributes"]["version"] == str(build_number)
    ]
    if not wanted:
        die(f"Apple has no build {build_number}.", "Has the upload finished?")
    processing = wanted[0]["attributes"]["processingState"]
    if processing != "VALID":
        die(f"Build {build_number} is {processing}, not VALID.")
    send(
        f"appStoreVersions/{vid}/relationships/build",
        "PATCH",
        {"data": {"type": "builds", "id": wanted[0]["id"]}},
    )
    print(f"build {build_number} attached")

    waiting = [
        s
        for s in get(f"reviewSubmissions?filter[app]={app}&limit=10").get("data", [])
        if s["attributes"]["state"] == "READY_FOR_REVIEW"
    ]
    if waiting:
        sid = waiting[0]["id"]
        print("adding to the submission already open")
    else:
        sid = send(
            "reviewSubmissions",
            "POST",
            {
                "data": {
                    "type": "reviewSubmissions",
                    "attributes": {"platform": "IOS"},
                    "relationships": {"app": {"data": {"type": "apps", "id": app}}},
                }
            },
        )["data"]["id"]
    if not get(f"reviewSubmissions/{sid}/items").get("data", []):
        send(
            "reviewSubmissionItems",
            "POST",
            {
                "data": {
                    "type": "reviewSubmissionItems",
                    "relationships": {
                        "reviewSubmission": {"data": {"type": "reviewSubmissions", "id": sid}},
                        "appStoreVersion": {"data": {"type": "appStoreVersions", "id": vid}},
                    },
                }
            },
        )
    send(
        f"reviewSubmissions/{sid}",
        "PATCH",
        {
            "data": {
                "type": "reviewSubmissions",
                "id": sid,
                "attributes": {"submitted": True},
            }
        },
    )
    print(f"{version_string} ({build_number}) is with Apple")


if __name__ == "__main__":
    what = sys.argv[1] if len(sys.argv) > 1 else "builds"
    if what == "submit":
        if len(sys.argv) != 5:
            die("Usage: asc.py submit <version> <build> <notes file>")
        submit(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        {"builds": builds, "versions": versions}.get(what, builds)()
