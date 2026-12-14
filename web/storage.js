// Copyright (c) 2026 Xishu Contributors
// SPDX-License-Identifier: AGPL-3.0-only
// IndexedDB serializes read/check/write across tabs, including ordinary HTTP origins.
const XishuStore = (() => {
  // Project sites may share an origin with other Pages projects.
  const scoped = (key) => (globalThis.XishuDemo?.prefix || "") + key;
  const name = scoped("xishu-documents"),
    legacyKey = scoped("youshu-workspaces-v2"),
    singleKey = scoped("youshu-state-v1"),
    seenKey = scoped("xishu-legacy-seen"),
    activeKey = scoped("xishu-active");
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const conflict = () =>
    Object.assign(
      Error(tr("其他标签页已修改画布。可先导出本页副本，再载入最新版本。")),
      { conflict: true },
    );
  function open() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(name, 1);
      req.onupgradeneeded = () => {
        for (const key of ["catalog", "canvases", "restore"])
          req.result.createObjectStore(key);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => db.close();
        resolve(db);
      };
      req.onblocked = () => reject(Error(tr("请先关闭其他正在升级的页面")));
      req.onerror = () => reject(req.error);
    });
  }
  const request = (r) =>
    new Promise((resolve, reject) => {
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
  async function transaction(db, mode, run) {
    const tx = db.transaction(["catalog", "canvases", "restore"], mode);
    const done = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || Error(tr("存储操作已取消")));
    });
    try {
      const result = await run(
        tx.objectStore("catalog"),
        tx.objectStore("canvases"),
        tx.objectStore("restore"),
      );
      await done;
      return result;
    } catch (e) {
      try {
        tx.abort();
      } catch {}
      await done.catch(() => {});
      throw e;
    }
  }
  async function hydrate(meta, store) {
    if (!meta) return null;
    const canvases = await Promise.all(
      meta.order.map((id) => request(store.get(id))),
    );
    return {
      canvases,
      activeId: meta.activeId,
      aiEnterToSend: meta.aiEnterToSend,
    };
  }
  // Detect edits made by an older tab even when no upgraded tab was open.
  function legacyStamp() {
    try {
      const raw = localStorage.getItem(legacyKey);
      if (raw === null) return null;
      let hash = 2166136261;
      for (let i = 0; i < raw.length; i++)
        hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
      return raw.length + "-" + (hash >>> 0);
    } catch {
      return null;
    }
  }
  function dismissLegacy() {
    try {
      sessionStorage.setItem(seenKey, legacyStamp());
    } catch {}
  }
  function legacy(fresh) {
    const raw = localStorage.getItem(legacyKey);
    if (raw !== null) return JSON.parse(raw);
    const single = localStorage.getItem(singleKey);
    const ws = fresh();
    if (single !== null) ws.canvases[0].state = JSON.parse(single);
    return ws;
  }
  function validate(ws, warnings) {
    return XishuModel.validate(XishuModel.backup(ws), warnings);
  }
  function create(notify, onremote) {
    let db,
      channel,
      meta,
      fault,
      queue = Promise.resolve(),
      pending = 0;
    let retryAllowed = false,
      sequence = 0,
      raw = null;
    function refresh() {
      if (!db || !meta || pending || fault) return;
      const ticket = sequence;
      read(true)
        .then(({ head, ws }) => {
          if (
            ticket !== sequence ||
            pending ||
            fault ||
            !head ||
            head.revision <= meta.revision
          )
            return;
          validate(ws);
          const changed = new Set(
            [...meta.order, ...head.order].filter(
              (id) => meta.versions.get(id) !== head.versions.get(id),
            ),
          );
          if (onremote(ws, changed)) {
            meta = head;
            sequence++;
          } else setFault(conflict());
        })
        .catch(setFault);
    }
    function setFault(e) {
      fault = e;
      notify(e.conflict ? "conflict" : "failed", e.message, retryAllowed);
    }
    const read = (onlyChanged = false) =>
      transaction(db, "readonly", async (catalog, docs) => {
        const head = await request(catalog.get("head"));
        return {
          head,
          ws:
            onlyChanged && head?.revision === meta?.revision
              ? null
              : await hydrate(head, docs),
        };
      });
    // A replacement saves one previous workspace. All data is read back before commit.
    async function replace(
      ws,
      initial = false,
      expected = meta?.revision,
      stamp = legacyStamp(),
    ) {
      const next = clone(ws);
      validate(next);
      const head = await transaction(
        db,
        "readwrite",
        async (catalog, docs, recovery) => {
          const current = await request(catalog.get("head"));
          if (initial && current) return null;
          if (current?.revision !== expected) throw conflict();
          if (current) recovery.put(await hydrate(current, docs), "previous");
          const revision = (current?.revision || 0) + 1;
          const order = next.canvases.map((c) => c.id);
          const updated = {
            order,
            revision,
            legacyStamp: stamp,
            versions: new Map(order.map((id) => [id, revision])),
            activeId: next.activeId,
            aiEnterToSend: !!next.aiEnterToSend,
          };
          docs.clear();
          for (const c of next.canvases) docs.put(c, c.id);
          catalog.put(updated, "head");
          const check = await hydrate(await request(catalog.get("head")), docs);
          if (
            JSON.stringify(check.canvases) !== JSON.stringify(next.canvases) ||
            check.activeId !== next.activeId ||
            check.aiEnterToSend !== !!next.aiEnterToSend
          )
            throw Error(tr("写入校验失败"));
          return updated;
        },
      );
      if (head) meta = head;
      return head;
    }
    async function load(fresh) {
      const warnings = [];
      let ws;
      try {
        db = await open();
        if (typeof BroadcastChannel !== "undefined") {
          channel = new BroadcastChannel(name);
          channel.onmessage = refresh;
        }
        window.addEventListener("focus", refresh);
        window.addEventListener("pageshow", refresh);
        window.addEventListener("storage", (e) => {
          if (e.key === legacyKey)
            notify("legacy", tr("有旧版页面写入，请关闭旧页面并检查旧稿。"));
        });

        let record = await read();
        if (!record.head) {
          try {
            raw =
              localStorage.getItem(legacyKey) ??
              localStorage.getItem(singleKey);
            ws = validate(legacy(fresh), warnings);
            retryAllowed = true;
          } catch (e) {
            throw Error(tr("旧数据读取失败。原件已保留。") + e.message);
          }
          await replace(ws, true);
          record = await read();
        }
        meta = record.head;
        // A broken existing record can only be replaced by explicit import.
        retryAllowed = false;
        let migrated;
        try {
          migrated = validate(record.ws, warnings);
        } catch (error) {
          const untouched = await read();
          raw = JSON.stringify(XishuModel.backup(untouched.ws));
          ws = fresh();
          throw Error(
            tr("已保存的画布校验失败，请下载原件后导入有效备份。") +
              error.message,
          );
        }
        retryAllowed = true;
        notify("saved");
        const latest = legacyStamp();
        let seen = null;
        try {
          seen = sessionStorage.getItem(seenKey);
        } catch {}
        if (latest && latest !== meta.legacyStamp && latest !== seen)
          notify("legacy");
        return { workspace: migrated, warnings };
      } catch (e) {
        if (!ws) {
          try {
            raw ??=
              localStorage.getItem(legacyKey) ??
              localStorage.getItem(singleKey);
            ws = validate(legacy(fresh), warnings);
          } catch {}
        }
        setFault(e);
        return { workspace: ws || fresh(), warnings };
      }
    }
    // Compare only records touched by this operation. Independent edits can coexist.
    async function commit(change) {
      const { writes, deletes, preference, activeId } = change;
      const base = meta;
      const updated = await transaction(
        db,
        "readwrite",
        async (catalog, docs) => {
          const current = await request(catalog.get("head"));
          if (!current || !base) throw conflict();
          for (const id of [...writes.map((c) => c.id), ...deletes]) {
            if (current.versions.get(id) !== base.versions.get(id))
              throw conflict();
          }
          if (
            preference !== undefined &&
            current.aiEnterToSend !== base.aiEnterToSend &&
            current.aiEnterToSend !== preference
          )
            throw conflict();
          current.revision++;
          for (const id of deletes) {
            current.versions.delete(id);
            docs.delete(id);
          }
          current.order = current.order.filter((id) => !deletes.includes(id));
          for (const canvas of writes) {
            if (!current.versions.has(canvas.id)) current.order.push(canvas.id);
            current.versions.set(canvas.id, current.revision);
            docs.put(canvas, canvas.id);
          }
          if (!current.order.length) throw conflict();
          if (preference !== undefined) current.aiEnterToSend = preference;
          current.activeId = current.versions.has(activeId)
            ? activeId
            : current.order[0];
          catalog.put(current, "head");
          return current;
        },
      );
      // Keep stale versions stale until the matching document has been loaded.
      if (updated.revision !== base.revision + 1) {
        const versions = new Map(base.versions);
        for (const { id } of writes) versions.set(id, updated.revision);
        for (const id of deletes) versions.delete(id);
        meta = {
          ...base,
          versions,
          aiEnterToSend: preference ?? base.aiEnterToSend,
        };
      } else meta = updated;
    }
    function enqueue(run) {
      pending++;
      sequence++;
      notify("saving");
      const next = queue
        .then(async () => {
          if (fault) throw fault;
          await run();
          channel?.postMessage("changed");
          return true;
        })
        .catch((e) => {
          setFault(e);
          return false;
        })
        .finally(() => {
          if (!--pending && !fault) {
            notify("saved");
            refresh();
          }
        });
      queue = next;
      return next;
    }
    function write(change) {
      if (fault) return;
      const isolated = clone(change);
      return enqueue(() => commit(isolated));
    }
    async function importAll(ws) {
      if (!db || fault?.conflict) throw fault || Error(tr("存储不可用"));
      await queue;
      if (fault?.conflict) throw fault;
      fault = null;
      if (!(await enqueue(() => replace(ws)))) throw fault;
      retryAllowed = true;
    }
    async function retry(ws) {
      if (!retryAllowed || !db || fault?.conflict)
        throw fault || Error(tr("请下载副本并重新载入"));
      fault = null;
      if (!(await enqueue(() => replace(ws)))) throw fault;
    }
    function previous() {
      if (!db) return null;
      return transaction(db, "readonly", (_, __, store) =>
        request(store.get("previous")),
      );
    }
    return {
      load,
      write,
      importAll,
      retry,
      previous,
      dismissLegacy,
      flush: () => queue,
      dirty: () => !!(pending || fault),
      raw: () => raw,
      refresh,
      revision: () => meta?.revision,
    };
  }
  return { create, legacy, legacyKey, activeKey };
})();
