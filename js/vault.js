/**
 * js/vault.js — Offline Notes Command Vault & RFC 6234 Pure-JS SHA-256 Verifier.
 *
 * Keeps LocalSkyMap in Minimalist Planisphere mode until unlocked via a hashed
 * command entered inside the Notes sheet. Plaintext passphrases are never stored
 * in source code or localStorage; matched command lines are automatically stripped
 * from saved notes so they leave no trace.
 */

export const VAULT_STORAGE_KEYS = {
  unlocked: "localskymap_pro_unlocked_v1",
  notes: "localskymap_notes_v1",
  notesV2: "localskymap_notes_v2",
  passHash: "localskymap_pro_passhash_v1",
};

// SHA-256 hex digest of the default UTF-8 unlock passphrase (no plaintext stored)
export const DEFAULT_UNLOCK_HASH =
  "8b33232a3bb5fe3bf099a98561cd4ab18d8e301e77acfedad8c89a197daf84a9";

const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

/** Encode any JS string (ASCII, CJK, emoji surrogate pairs) to UTF-8 bytes */
export function utf8Bytes(str) {
  const s = String(str ?? "");
  const out = [];
  for (let i = 0; i < s.length; i++) {
    let cp = s.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length) {
      const lo = s.charCodeAt(i + 1);
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (lo - 0xdc00);
        i++;
      }
    }
    if (cp < 0x80) {
      out.push(cp);
    } else if (cp < 0x800) {
      out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp < 0x10000) {
      out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      );
    }
  }
  return new Uint8Array(out);
}

/** Synchronous RFC 6234 / FIPS 180-4 SHA-256 hex digest (works offline, HTTP, HTTPS & JSC) */
export function sha256Hex(str) {
  const bytes = utf8Bytes(str);
  const bitLen = bytes.length * 8;
  const paddedLen = (((bytes.length + 9 + 63) >> 6) << 6);
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  const hiBits = Math.floor(bitLen / 0x100000000);
  const loBits = bitLen >>> 0;
  view.setUint32(paddedLen - 8, hiBits, false);
  view.setUint32(paddedLen - 4, loBits, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, "0"))
    .join("");
}

/**
 * Parse submitted Notes text for vault commands, automatically stripping command
 * lines from the saved note so passphrases never remain visible in Notes.
 *
 * Supported commands (one per line):
 *  - `/unlock <passphrase>` or bare `<passphrase>` matching SHA-256 digest -> unlock
 *  - `/lock` -> re-lock to Minimalist Planisphere
 *  - `/setpass <newPassphrase>` (only while unlocked, >= 3 chars) -> set custom local SHA-256 hash
 *  - `/resetpass` (only while unlocked) -> revert to built-in default hash
 */
export function processNoteSubmission(rawText, { isUnlocked = false, activeHash = null } = {}) {
  const expectedHash = (activeHash && /^[0-9a-f]{64}$/i.test(activeHash))
    ? activeHash.toLowerCase()
    : DEFAULT_UNLOCK_HASH;

  const lines = String(rawText ?? "").replace(/\r\n/g, "\n").split("\n");
  const kept = [];
  let action = "none";
  let newHash = null;

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      kept.push(rawLine);
      continue;
    }

    // 1. Re-lock command
    if (/^\/lock$/i.test(trimmed)) {
      action = "lock";
      continue; // strip command line
    }

    // 2. Explicit `/unlock <passphrase>` command
    const unlockMatch = trimmed.match(/^\/unlock\s+(.+)$/i);
    if (unlockMatch) {
      const candidate = unlockMatch[1].trim();
      if (sha256Hex(candidate) === expectedHash) {
        action = "unlock";
      } else if (action === "none") {
        action = "unlock_failed";
      }
      continue; // always strip attempted `/unlock` line so secret leaves no trace
    }

    // 3. Bare passphrase line (exact SHA-256 match only — zero false positives on normal notes)
    if (!trimmed.startsWith("/") && sha256Hex(trimmed) === expectedHash) {
      action = "unlock";
      continue; // strip passphrase line
    }

    // 4. Change personal local passphrase (only when already unlocked)
    const setPassMatch = trimmed.match(/^\/setpass\s+(.+)$/i);
    if (setPassMatch) {
      const nextPass = setPassMatch[1].trim();
      if (isUnlocked && nextPass.length >= 3) {
        action = "setpass";
        newHash = sha256Hex(nextPass);
      } else if (action === "none") {
        action = "setpass_denied";
      }
      continue; // always strip command line
    }

    // 5. Reset custom passphrase back to default (only when already unlocked)
    if (/^\/resetpass$/i.test(trimmed)) {
      if (isUnlocked) {
        action = "resetpass";
      }
      continue;
    }

    kept.push(rawLine);
  }

  // Clean trailing empty lines introduced solely by stripping command lines
  let cleanedText = kept.join("\n");
  if (action !== "none") {
    cleanedText = cleanedText.replace(/\n{3,}/g, "\n\n").trim();
  }

  return {
    action,
    cleanedText,
    newHash,
  };
}

/** Derive clean display title for a note (explicit title or first non-empty body line) */
export function getNoteDisplayTitle(note) {
  if (!note) return "未命名筆記";
  const t = String(note.title || "").trim();
  if (t) return t;
  const firstLine = String(note.body || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  if (firstLine) {
    return firstLine.length > 28 ? `${firstLine.slice(0, 28)}…` : firstLine;
  }
  return note.kind === "location" && note.locName ? `${note.locName} 觀星筆記` : "未命名筆記";
}

/** Normalize raw notes array (or migrate legacy plain string note) sorted newest-first */
export function normalizeNotesStore(raw, legacyPlainText = "") {
  const out = [];
  const seen = new Set();
  const arr = Array.isArray(raw) ? raw : [];
  const now = Date.now();

  for (const item of arr) {
    if (!item || typeof item !== "object") continue;
    const id = String(item.id || `n_${now}_${Math.random().toString(36).slice(2, 8)}`);
    if (seen.has(id)) continue;
    seen.add(id);

    const kind = item.kind === "location" ? "location" : "general";
    const title = String(item.title || "").trim();
    const body = String(item.body || "");
    const locName = kind === "location" ? String(item.locName || "").trim() : "";
    const lat = kind === "location" && Number.isFinite(Number(item.lat)) ? Number(item.lat) : null;
    const lon = kind === "location" && Number.isFinite(Number(item.lon)) ? Number(item.lon) : null;
    const createdAt = Number.isFinite(Number(item.createdAt)) ? Number(item.createdAt) : now;
    const updatedAt = Number.isFinite(Number(item.updatedAt)) ? Number(item.updatedAt) : createdAt;

    out.push({ id, kind, title, body, locName, lat, lon, createdAt, updatedAt });
  }

  // Seamless one-time migration from legacy v1 plain string note if v2 list is empty
  const legacy = String(legacyPlainText || "").trim();
  if (out.length === 0 && legacy) {
    out.push({
      id: `n_legacy_${now}`,
      kind: "general",
      title: "",
      body: legacy,
      locName: "",
      lat: null,
      lon: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

/**
 * Filter notes by lock state, category tab, location name & keyword query.
 * Strictly hides ALL location notes when `isUnlocked` is false.
 */
export function filterNotes(notes, { isUnlocked = false, tab = "all", locFilter = "all", query = "" } = {}) {
  const q = String(query || "").trim().toLowerCase();
  const list = Array.isArray(notes) ? notes : [];

  return list
    .filter((n) => {
      if (!isUnlocked && n.kind !== "general") return false;
      if (isUnlocked) {
        if (tab === "location" && n.kind !== "location") return false;
        if (tab === "general" && n.kind !== "general") return false;
        if (locFilter && locFilter !== "all") {
          if (n.kind !== "location" || n.locName !== locFilter) return false;
        }
      }
      if (q) {
        const hay = `${n.title || ""} ${n.body || ""} ${isUnlocked ? (n.locName || "") : ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Insert or update a note entry and return a fresh newest-first array */
export function upsertNote(notes, draft, nowMs = Date.now()) {
  const list = Array.isArray(notes) ? notes.slice() : [];
  const kind = draft.kind === "location" ? "location" : "general";
  const locName = kind === "location" ? String(draft.locName || "").trim() : "";
  const lat = kind === "location" && Number.isFinite(Number(draft.lat)) ? Number(draft.lat) : null;
  const lon = kind === "location" && Number.isFinite(Number(draft.lon)) ? Number(draft.lon) : null;
  const title = String(draft.title || "").trim();
  const body = String(draft.body || "");

  const idx = draft.id ? list.findIndex((x) => x.id === draft.id) : -1;
  if (idx >= 0) {
    list[idx] = {
      ...list[idx],
      kind,
      title,
      body,
      locName,
      lat,
      lon,
      updatedAt: nowMs,
    };
  } else {
    const id = draft.id || `n_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
    list.unshift({
      id,
      kind,
      title,
      body,
      locName,
      lat,
      lon,
      createdAt: nowMs,
      updatedAt: nowMs,
    });
  }
  return list.sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Remove a note by ID */
export function deleteNoteById(notes, id) {
  return (Array.isArray(notes) ? notes : []).filter((n) => n.id !== id);
}

/** Collect distinct saved location names (+ latest known lat/lon) from location notes */
export function collectDistinctNoteLocations(notes) {
  const map = new Map();
  for (const n of (Array.isArray(notes) ? notes : [])) {
    if (n.kind !== "location" || !n.locName) continue;
    if (!map.has(n.locName)) {
      map.set(n.locName, { name: n.locName, lat: n.lat, lon: n.lon, count: 1 });
    } else {
      const entry = map.get(n.locName);
      entry.count += 1;
      if (entry.lat == null && n.lat != null) {
        entry.lat = n.lat;
        entry.lon = n.lon;
      }
    }
  }
  return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh-Hant"));
}

/** Build clean JSON backup payload (strictly notes only — zero hashes or unlock flags) */
export function exportNotesPayload(notes, nowDate = new Date()) {
  const cleanNotes = normalizeNotesStore(notes).map((n) => ({
    id: n.id,
    kind: n.kind,
    title: n.title,
    body: n.body,
    locName: n.locName,
    lat: n.lat,
    lon: n.lon,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
  }));
  return {
    app: "LocalSkyMap",
    version: 2,
    exportedAt: nowDate.toISOString(),
    notes: cleanNotes,
  };
}

/** Merge imported JSON backup payload into existing notes without destructive overwrite */
export function mergeImportedNotes(existingNotes, payload) {
  const incomingRaw = Array.isArray(payload)
    ? payload
    : (payload && Array.isArray(payload.notes) ? payload.notes : null);
  if (!incomingRaw) return { notes: normalizeNotesStore(existingNotes), added: 0, updated: 0 };

  const incoming = normalizeNotesStore(incomingRaw);
  const byId = new Map(normalizeNotesStore(existingNotes).map((n) => [n.id, n]));
  let added = 0;
  let updated = 0;

  for (const item of incoming) {
    const prev = byId.get(item.id);
    if (!prev) {
      byId.set(item.id, item);
      added++;
    } else if (item.updatedAt > prev.updatedAt) {
      byId.set(item.id, item);
      updated++;
    }
  }

  return {
    notes: Array.from(byId.values()).sort((a, b) => b.updatedAt - a.updatedAt),
    added,
    updated,
  };
}
