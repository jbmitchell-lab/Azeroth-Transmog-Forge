#!/usr/bin/env python3
"""
Builds src/data/legionArtifacts.json from official Blizzard DB2 tables on wago.tools
cross-referenced with server/data/itemModifierDisplayIndex.json & itemDisplayIndex.json.

Covers all 36 Legion class-spec Artifacts, paired main-hand + off-hand items via
ItemChildEquipment.db2, all 6 appearance sets, and all 4 color tints per set.
"""

import csv
import io
import json
import os
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MOD_INDEX_PATH = os.path.join(ROOT, "server", "data", "itemModifierDisplayIndex.json")
DISP_INDEX_PATH = os.path.join(ROOT, "server", "data", "itemDisplayIndex.json")
OUT_PATH = os.path.join(ROOT, "src", "data", "legionArtifacts.json")


def fetch_csv(name: str):
    url = f"https://wago.tools/db2/{name}/csv"
    req = urllib.request.Request(url, headers={"User-Agent": "Azeroth-Lost-And-Found/1.0"})
    with urllib.request.urlopen(req, timeout=120) as r:
        return list(csv.DictReader(io.StringIO(r.read().decode("utf-8", errors="replace"))))


def swatch_to_hex(raw_val: str) -> str:
    try:
        n = int(raw_val) & 0xFFFFFFFF
        # Blizzard UiSwatchColor is 0x00RRGGBB (or 0xAARRGGBB)
        r = (n >> 16) & 0xFF
        g = (n >> 8) & 0xFF
        b = n & 0xFF
        return f"#{r:02x}{g:02x}{b:02x}"
    except Exception:
        return "#94a3b8"


def normalize_oh_inv(inv: int) -> int:
    # Off-hand weapons: 13 (1H) or 21 (MH) -> 22 (OH); keep 14 (Shield) / 23 (Held in OH) / 17 (2H Fury)
    if inv in (13, 21):
        return 22
    return inv


def main():
    print("Loading local display indexes...")
    with open(MOD_INDEX_PATH, "r", encoding="utf-8") as f:
        mod_idx = json.load(f)
    with open(DISP_INDEX_PATH, "r", encoding="utf-8") as f:
        disp_idx = json.load(f)

    print("Fetching DB2 tables from wago.tools...")
    artifacts_raw = fetch_csv("Artifact")
    sets_raw = fetch_csv("ArtifactAppearanceSet")
    apps_raw = fetch_csv("ArtifactAppearance")
    specs_raw = fetch_csv("ChrSpecialization")
    child_raw = fetch_csv("ItemChildEquipment")

    spec_by_id = {s["ID"]: s for s in specs_raw}
    # Filter to the 36 real Legion class Artifacts (ID <= 60 and ChrSpecializationID != 0)
    artifacts = {
        a["ID"]: a
        for a in artifacts_raw
        if a.get("ChrSpecializationID", "0") != "0" and int(a["ID"]) <= 60
    }

    child_by_parent = {}
    for row in child_raw:
        pid = row.get("ParentItemID", "0")
        cid = row.get("ChildItemID", "0")
        slot = int(row.get("ChildItemEquipSlot", "0") or 0)
        if pid != "0" and cid != "0":
            child_by_parent[pid] = (cid, slot)

    # Stream ItemSparse to map ArtifactID -> primary item + item names for all relevant items
    print("Streaming ItemSparse.db2...")
    url = "https://wago.tools/db2/ItemSparse/csv"
    req = urllib.request.Request(url, headers={"User-Agent": "Azeroth-Lost-And-Found/1.0"})
    primary_by_art = {}
    name_by_item = {}
    inv_by_item = {}

    child_item_ids = {cid for cid, _ in child_by_parent.values()}

    with urllib.request.urlopen(req, timeout=180) as r:
        reader = csv.DictReader(io.TextIOWrapper(r, encoding="utf-8", errors="replace"))
        for row in reader:
            iid = row["ID"]
            aid = row.get("ArtifactID", "0")
            name = (row.get("Display_lang") or "").strip()
            inv = int(row.get("InventoryType", "0") or 0)

            if iid in child_item_ids:
                name_by_item[iid] = name
                inv_by_item[iid] = inv

            if aid in artifacts and inv > 0 and "Test Artifact" not in name:
                # Prefer items that actually have modifier 9 in mod_idx
                has_mod = f"{iid}:9" in mod_idx
                existing = primary_by_art.get(aid)
                if existing is None or (has_mod and not existing[1]):
                    primary_by_art[aid] = (iid, has_mod)
                name_by_item[iid] = name
                inv_by_item[iid] = inv

    # Group sets by ArtifactID and appearances by ArtifactAppearanceSetID
    sets_by_art = {}
    for s in sets_raw:
        aid = s.get("ArtifactID", "0")
        if aid in artifacts:
            sets_by_art.setdefault(aid, []).append(s)
    for aid in sets_by_art:
        sets_by_art[aid].sort(key=lambda x: (int(x.get("DisplayIndex", 0) or 0), int(x["ID"])))

    apps_by_set = {}
    for ap in apps_raw:
        sid = ap.get("ArtifactAppearanceSetID", "0")
        apps_by_set.setdefault(sid, []).append(ap)
    for sid in apps_by_set:
        apps_by_set[sid].sort(key=lambda x: (int(x.get("DisplayIndex", 0) or 0), int(x["ID"])))

    out_list = []
    for aid in sorted(artifacts.keys(), key=int):
        art = artifacts[aid]
        spec = spec_by_id.get(art["ChrSpecializationID"], {})
        class_id = int(spec.get("ClassID", 0) or 0)
        spec_id = int(art["ChrSpecializationID"])
        spec_name = (spec.get("Name_lang") or "").strip()

        if aid not in primary_by_art:
            print(f"WARNING: No primary item found for Artifact {aid} ({art['Name_lang']})")
            continue

        primary_id = primary_by_art[aid][0]
        child_info = child_by_parent.get(primary_id)

        # Determine mainHand vs offHand item IDs
        # ChildItemEquipSlot == 15 -> child is MainHand, parent is OffHand (Shield / Held in OH)
        # ChildItemEquipSlot == 16 -> parent is MainHand, child is OffHand
        if child_info and child_info[1] == 15:
            mh_id = child_info[0]
            oh_id = primary_id
        elif child_info and child_info[1] == 16:
            mh_id = primary_id
            oh_id = child_info[0]
        else:
            mh_id = primary_id
            oh_id = None

        mh_name = name_by_item.get(mh_id) or art["Name_lang"]
        oh_name = name_by_item.get(oh_id) if oh_id else None

        built_sets = []
        for s in sets_by_art.get(aid, []):
            sid = s["ID"]
            set_name = (s.get("Name_lang") or "").strip() or art["Name_lang"]
            tints = []
            for ap in apps_by_set.get(sid, []):
                mod_id = int(ap.get("ItemAppearanceModifierID", 0) or 0)
                if mod_id <= 0:
                    continue
                mh_disp = mod_idx.get(f"{mh_id}:{mod_id}") or disp_idx.get(mh_id)
                if not mh_disp:
                    continue
                tint = {
                    "id": int(ap["ID"]),
                    "mod": mod_id,
                    "swatch": swatch_to_hex(ap.get("UiSwatchColor", "0")),
                    "mh": [int(mh_disp[0]), int(mh_disp[1])],
                }
                if oh_id:
                    oh_disp = mod_idx.get(f"{oh_id}:{mod_id}") or disp_idx.get(oh_id)
                    if oh_disp:
                        tint["oh"] = [normalize_oh_inv(int(oh_disp[0])), int(oh_disp[1])]
                tints.append(tint)
            if tints:
                built_sets.append({
                    "id": int(sid),
                    "name": set_name,
                    "tints": tints,
                })

        out_list.append({
            "artifactId": int(aid),
            "classId": class_id,
            "specId": spec_id,
            "specName": spec_name,
            "name": art["Name_lang"].strip(),
            "mainHand": {"itemId": int(mh_id), "name": mh_name},
            "offHand": {"itemId": int(oh_id), "name": oh_name} if oh_id else None,
            "sets": built_sets,
        })

    out_list.sort(key=lambda x: (x["classId"], x["specName"]))
    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out_list, f, separators=(",", ":"))

    size_kb = os.path.getsize(OUT_PATH) / 1024
    total_sets = sum(len(x["sets"]) for x in out_list)
    total_tints = sum(sum(len(s["tints"]) for s in x["sets"]) for x in out_list)
    print(f"Wrote {OUT_PATH} ({size_kb:.1f} KB): {len(out_list)} artifacts, {total_sets} sets, {total_tints} tints")

    # Sanity check Shaman
    for x in out_list:
        if x["classId"] == 7:
            print("  Shaman:", x["specName"], "->", x["mainHand"], "+", x["offHand"], f"({len(x['sets'])} sets)")
            for s in x["sets"][:2]:
                print("    Set:", s["name"], "tints:", [(t["mod"], t["swatch"], t["mh"], t.get("oh")) for t in s["tints"]])


if __name__ == "__main__":
    main()
