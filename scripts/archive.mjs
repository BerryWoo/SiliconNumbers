// Copyright (c) 2026 Xishu Contributors
// SPDX-License-Identifier: AGPL-3.0-only
import { crc32, deflateRawSync } from "node:zlib";

// Deterministic, small ZIP32 archives of the explicitly listed release files.
// Fixed DOS timestamp (1980-01-01), UTF-8 paths, no host paths or extra fields.
export function archive(folder, entries) {
  const local = [],
    central = [];
  let offset = 0;
  for (const [path, data] of entries) {
    const name = Buffer.from(folder + "/" + path);
    const raw = Buffer.from(data);
    const compressed = deflateRawSync(raw, { level: 9 });
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x800, 2);
    common.writeUInt16LE(8, 4);
    common.writeUInt16LE(33, 8);
    common.writeUInt32LE(crc32(raw), 10);
    common.writeUInt32LE(compressed.length, 14);
    common.writeUInt32LE(raw.length, 18);
    common.writeUInt16LE(name.length, 22);
    const header = Buffer.from("504b0304", "hex");
    local.push(header, common, name, compressed);
    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50);
    directory.writeUInt16LE(20, 4);
    common.copy(directory, 6);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, name);
    offset += header.length + common.length + name.length + compressed.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}
