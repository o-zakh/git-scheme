import { CommitNode, RepoState } from './types';

export interface ImportedRepoResult {
  repoName: string;
  state: RepoState;
  totalCommitsFound: number;
  importedCommitCount: number;
  branchCount: number;
  sourceLabel: string;
}

interface RawCommit {
  fullHash: string;
  parentHashes: string[];
  author: string;
  timestamp: number; // unix seconds
  message: string;
}

const textDecoder = new TextDecoder('utf-8');

/** Decompresses a zlib-wrapped byte array using native browser DecompressionStream. */
async function zlibInflate(data: Uint8Array, expectedSize?: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Ваш браузер не поддерживает DecompressionStream. Используйте вставку вывода git log.');
  }
  const ds = new DecompressionStream('deflate');
  const writer = ds.writable.getWriter();
  const reader = ds.readable.getReader();

  const chunks: Uint8Array[] = [];
  let totalLen = 0;

  // Write in background while reading to avoid backpressure deadlock
  const writePromise = (async () => {
    try {
      await writer.write(new Uint8Array(data));
      await writer.close();
    } catch {
      // Ignore trailing-byte errors if deflate stream already closed cleanly
    }
  })();

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        totalLen += value.byteLength;
      }
      if (expectedSize !== undefined && totalLen >= expectedSize) {
        // Enough bytes collected for pack object
        await reader.cancel().catch(() => undefined);
        break;
      }
    }
  } catch (err) {
    if (expectedSize === undefined || totalLen < expectedSize) {
      if (totalLen === 0) throw err;
    }
  }

  await writePromise;

  const out = new Uint8Array(totalLen);
  let offset = 0;
  for (const ch of chunks) {
    out.set(ch, offset);
    offset += ch.byteLength;
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function readUint32BE(view: DataView, offset: number): number {
  return view.getUint32(offset, false);
}

function formatDate(unixSeconds: number): string {
  if (!unixSeconds || !Number.isFinite(unixSeconds)) return '';
  try {
    return new Date(unixSeconds * 1000).toLocaleString('ru-RU', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function parseCommitBody(fullHash: string, body: string): RawCommit {
  const splitIdx = body.indexOf('\n\n');
  const headerPart = splitIdx >= 0 ? body.slice(0, splitIdx) : body;
  const rawMessage = splitIdx >= 0 ? body.slice(splitIdx + 2) : '';
  const firstLineMsg = rawMessage.trim().split('\n')[0]?.trim() || '(без сообщения)';

  const parentHashes: string[] = [];
  let author = '';
  let timestamp = 0;

  for (const line of headerPart.split('\n')) {
    if (line.startsWith('parent ')) {
      const p = line.slice(7).trim();
      if (p) parentHashes.push(p);
    } else if (line.startsWith('author ')) {
      const rest = line.slice(7).trim();
      // Format: Name <email> 1700000000 +0300
      const match = rest.match(/^(.*?)\s*<[^>]*>\s+(\d+)/);
      if (match) {
        author = match[1].trim() || 'Автор';
        timestamp = parseInt(match[2], 10) || 0;
      } else {
        author = rest;
      }
    }
  }

  return { fullHash, parentHashes, author, timestamp, message: firstLineMsg };
}

function parseTagTarget(body: string): string | null {
  for (const line of body.split('\n')) {
    if (line.startsWith('object ')) {
      return line.slice(7).trim();
    }
    if (line === '') break;
  }
  return null;
}

/** Git binary delta reconstruction for OFS_DELTA / REF_DELTA pack objects. */
function applyDelta(base: Uint8Array, delta: Uint8Array): Uint8Array {
  let pos = 0;
  const readVarInt = () => {
    let result = 0;
    let shift = 0;
    while (pos < delta.length) {
      const b = delta[pos++];
      result |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
    }
    return result;
  };

  readVarInt(); // source size
  const targetSize = readVarInt();
  const out = new Uint8Array(targetSize);
  let outPos = 0;

  while (pos < delta.length) {
    const cmd = delta[pos++];
    if (cmd & 0x80) {
      // Copy from base
      let cpOff = 0;
      let cpSize = 0;
      if (cmd & 0x01) cpOff = delta[pos++];
      if (cmd & 0x02) cpOff |= delta[pos++] << 8;
      if (cmd & 0x04) cpOff |= delta[pos++] << 16;
      if (cmd & 0x08) cpOff |= delta[pos++] << 24;
      if (cmd & 0x10) cpSize = delta[pos++];
      if (cmd & 0x20) cpSize |= delta[pos++] << 8;
      if (cmd & 0x40) cpSize |= delta[pos++] << 16;
      if (cpSize === 0) cpSize = 0x10000;
      out.set(base.subarray(cpOff, cpOff + cpSize), outPos);
      outPos += cpSize;
    } else if (cmd > 0) {
      // Insert new bytes
      out.set(delta.subarray(pos, pos + cmd), outPos);
      pos += cmd;
      outPos += cmd;
    } else {
      throw new Error('Повреждённый delta-объект в pack-файле.');
    }
  }

  return out;
}

interface PackReader {
  shaToOffset: Map<string, number>;
  offsetToNextOffset: Map<number, number>;
  getPackBytes: () => Promise<Uint8Array>;
  packBytesCache: Uint8Array | null;
}

async function createPackReader(
  idxFile: () => Promise<Uint8Array>,
  packFile: () => Promise<Uint8Array>
): Promise<PackReader | null> {
  const idxBytes = await idxFile();
  if (idxBytes.length < 1032) return null;
  const view = new DataView(idxBytes.buffer, idxBytes.byteOffset, idxBytes.byteLength);
  const magic = readUint32BE(view, 0);
  const version = readUint32BE(view, 4);
  if (magic !== 0xff744f63 || version !== 2) return null;

  const totalObjects = readUint32BE(view, 8 + 255 * 4);
  const shaStart = 8 + 256 * 4;
  const crcStart = shaStart + totalObjects * 20;
  const offStart = crcStart + totalObjects * 4;
  const largeOffStart = offStart + totalObjects * 4;

  const shaToOffset = new Map<string, number>();
  const offsets: number[] = [];

  for (let i = 0; i < totalObjects; i++) {
    const sha = bytesToHex(idxBytes.subarray(shaStart + i * 20, shaStart + (i + 1) * 20));
    const rawOff = readUint32BE(view, offStart + i * 4);
    let offset = rawOff;
    if (rawOff & 0x80000000) {
      const largeIdx = rawOff & 0x7fffffff;
      const hi = readUint32BE(view, largeOffStart + largeIdx * 8);
      const lo = readUint32BE(view, largeOffStart + largeIdx * 8 + 4);
      offset = hi * 0x100000000 + lo;
    }
    shaToOffset.set(sha, offset);
    offsets.push(offset);
  }

  offsets.sort((a, b) => a - b);
  const offsetToNextOffset = new Map<number, number>();
  for (let i = 0; i < offsets.length - 1; i++) {
    offsetToNextOffset.set(offsets[i], offsets[i + 1]);
  }

  const reader: PackReader = {
    shaToOffset,
    offsetToNextOffset,
    packBytesCache: null,
    getPackBytes: async () => {
      if (!reader.packBytesCache) {
        reader.packBytesCache = await packFile();
      }
      return reader.packBytesCache;
    },
  };
  return reader;
}

async function readPackObjectAtOffset(
  pack: PackReader,
  offset: number,
  lookupBySha: (sha: string) => Promise<{ type: number; data: Uint8Array } | null>,
  depth = 0
): Promise<{ type: number; data: Uint8Array } | null> {
  if (depth > 64) return null;
  const packBytes = await pack.getPackBytes();
  let pos = offset;
  let b = packBytes[pos++];
  const type = (b >> 4) & 7;
  let size = b & 0x0f;
  let shift = 4;
  while (b & 0x80) {
    b = packBytes[pos++];
    size |= (b & 0x7f) << shift;
    shift += 7;
  }

  // Skip blobs (3) and trees (2) immediately for speed
  if (type === 2 || type === 3) return null;

  const endOffset = pack.offsetToNextOffset.get(offset) ?? packBytes.length - 20;

  if (type === 1 || type === 4) {
    const data = await zlibInflate(packBytes.subarray(pos, endOffset), size);
    return { type, data };
  }

  if (type === 6) {
    // OFS_DELTA
    let nb = packBytes[pos++];
    let backOff = nb & 0x7f;
    while (nb & 0x80) {
      nb = packBytes[pos++];
      backOff = ((backOff + 1) << 7) | (nb & 0x7f);
    }
    const baseObj = await readPackObjectAtOffset(pack, offset - backOff, lookupBySha, depth + 1);
    if (!baseObj) return null;
    const delta = await zlibInflate(packBytes.subarray(pos, endOffset), size);
    return { type: baseObj.type, data: applyDelta(baseObj.data, delta) };
  }

  if (type === 7) {
    // REF_DELTA
    const baseSha = bytesToHex(packBytes.subarray(pos, pos + 20));
    pos += 20;
    const baseObj = await lookupBySha(baseSha);
    if (!baseObj) return null;
    const delta = await zlibInflate(packBytes.subarray(pos, endOffset), size);
    return { type: baseObj.type, data: applyDelta(baseObj.data, delta) };
  }

  return null;
}

/**
 * Abstraction over a `.git` folder so both `<input webkitdirectory>` and
 * `window.showDirectoryPicker()` share the exact same Git parser.
 */
export interface GitDirectorySource {
  repoName: string;
  listPaths: () => string[];
  readText: (relativePath: string) => Promise<string | null>;
  readBytes: (relativePath: string) => Promise<Uint8Array | null>;
}

/** Normalizes a FileList from `<input type="file" webkitdirectory>` into a GitDirectorySource. */
export function sourceFromFileList(files: FileList): GitDirectorySource | null {
  const fileArray = Array.from(files);
  if (fileArray.length === 0) return null;

  const firstRel = fileArray[0].webkitRelativePath || fileArray[0].name;
  const rootFolder = firstRel.split('/')[0] || 'repository';

  const map = new Map<string, File>();
  let foundGit = false;

  for (const file of fileArray) {
    const rel = (file.webkitRelativePath || file.name).replace(/\\/g, '/');
    const gitIdx = rel.indexOf('/.git/');
    if (gitIdx >= 0) {
      foundGit = true;
      const inside = rel.slice(gitIdx + '/.git/'.length);
      map.set(inside, file);
    } else if (rel.startsWith('.git/')) {
      foundGit = true;
      map.set(rel.slice('.git/'.length), file);
    } else {
      // User picked the `.git` directory itself
      const parts = rel.split('/');
      if (parts.length > 1) {
        map.set(parts.slice(1).join('/'), file);
      }
    }
  }

  // Verify it actually looks like a Git dir
  if (!map.has('HEAD') && !foundGit) {
    return null;
  }

  const repoName =
    rootFolder === '.git' ? 'Локальный репозиторий' : rootFolder;

  return {
    repoName,
    listPaths: () => Array.from(map.keys()),
    readText: async (p) => {
      const f = map.get(p);
      return f ? await f.text() : null;
    },
    readBytes: async (p) => {
      const f = map.get(p);
      return f ? new Uint8Array(await f.arrayBuffer()) : null;
    },
  };
}

/** Reads a real directory via File System Access API (`showDirectoryPicker`). */
export async function sourceFromDirectoryHandle(
  handle: any // FileSystemDirectoryHandle
): Promise<GitDirectorySource | null> {
  let gitHandle: any = handle;
  let repoName = handle.name || 'repository';

  // If user chose the project root, try diving into `.git`
  try {
    gitHandle = await handle.getDirectoryHandle('.git');
  } catch {
    // Check if the chosen folder IS `.git` (contains HEAD)
    try {
      await handle.getFileHandle('HEAD');
      gitHandle = handle;
      if (repoName === '.git') repoName = 'Локальный репозиторий';
    } catch {
      return null;
    }
  }

  const allFiles = new Map<string, any>();

  async function walk(dir: any, prefix: string, depth = 0) {
    if (depth > 6) return;
    for await (const [name, entry] of dir.entries()) {
      const path = prefix ? `${prefix}/${name}` : name;
      if (entry.kind === 'file') {
        // Only collect metadata files we actually need inside .git
        if (
          path === 'HEAD' ||
          path === 'packed-refs' ||
          path.startsWith('refs/') ||
          path.startsWith('objects/')
        ) {
          allFiles.set(path, entry);
        }
      } else if (entry.kind === 'directory') {
        if (
          name === 'refs' ||
          name === 'heads' ||
          name === 'remotes' ||
          name === 'tags' ||
          name === 'objects' ||
          name === 'pack' ||
          prefix.startsWith('refs/') ||
          (prefix === 'objects' && /^[0-9a-f]{2}$/i.test(name))
        ) {
          await walk(entry, path, depth + 1);
        }
      }
    }
  }

  await walk(gitHandle, '');

  return {
    repoName,
    listPaths: () => Array.from(allFiles.keys()),
    readText: async (p) => {
      const entry = allFiles.get(p);
      if (!entry) return null;
      const file: File = await entry.getFile();
      return await file.text();
    },
    readBytes: async (p) => {
      const entry = allFiles.get(p);
      if (!entry) return null;
      const file: File = await entry.getFile();
      return new Uint8Array(await file.arrayBuffer());
    },
  };
}

/** Main entry point: parses a GitDirectorySource into our sandbox RepoState. */
export async function importFromGitSource(
  source: GitDirectorySource,
  maxCommits = 150
): Promise<ImportedRepoResult> {
  const paths = source.listPaths();
  const branches: Record<string, string> = {};
  const tags: Record<string, string> = {};

  // 1. Parse packed-refs first (loose refs override packed ones)
  const packedRefs = await source.readText('packed-refs');
  if (packedRefs) {
    let lastTagName: string | null = null;
    for (const rawLine of packedRefs.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.startsWith('^') && lastTagName) {
        // Peeled commit SHA for annotated tag
        tags[lastTagName] = line.slice(1).trim();
        lastTagName = null;
        continue;
      }
      const [sha, ref] = line.split(/\s+/);
      if (!sha || !ref) continue;
      if (ref.startsWith('refs/heads/')) {
        branches[ref.slice('refs/heads/'.length)] = sha;
      } else if (ref.startsWith('refs/remotes/')) {
        const shortRemote = ref.slice('refs/remotes/'.length);
        if (!shortRemote.endsWith('/HEAD')) {
          branches[shortRemote] = sha;
        }
      } else if (ref.startsWith('refs/tags/')) {
        const tName = ref.slice('refs/tags/'.length);
        tags[tName] = sha;
        lastTagName = tName;
      }
    }
  }

  // 2. Read loose refs
  for (const p of paths) {
    if (p.startsWith('refs/heads/')) {
      const name = p.slice('refs/heads/'.length);
      const val = (await source.readText(p))?.trim();
      if (val && /^[0-9a-f]{40}$/i.test(val)) branches[name] = val;
    } else if (p.startsWith('refs/remotes/') && !p.endsWith('/HEAD')) {
      const name = p.slice('refs/remotes/'.length);
      const val = (await source.readText(p))?.trim();
      if (val && /^[0-9a-f]{40}$/i.test(val)) branches[name] = val;
    } else if (p.startsWith('refs/tags/')) {
      const name = p.slice('refs/tags/'.length);
      const val = (await source.readText(p))?.trim();
      if (val && /^[0-9a-f]{40}$/i.test(val)) tags[name] = val;
    }
  }

  // 3. Parse HEAD
  const headText = (await source.readText('HEAD'))?.trim() ?? '';
  let headBranch: string | null = null;
  let headSha: string | null = null;

  if (headText.startsWith('ref:')) {
    const refPath = headText.slice(4).trim();
    if (refPath.startsWith('refs/heads/')) {
      headBranch = refPath.slice('refs/heads/'.length);
      headSha = branches[headBranch] ?? null;
    }
  } else if (/^[0-9a-f]{40}$/i.test(headText)) {
    headSha = headText;
  }

  // 4. Prepare pack readers
  const packReaders: PackReader[] = [];
  for (const p of paths) {
    if (p.startsWith('objects/pack/') && p.endsWith('.idx')) {
      const packPath = p.slice(0, -4) + '.pack';
      if (paths.includes(packPath)) {
        const reader = await createPackReader(
          async () => (await source.readBytes(p)) ?? new Uint8Array(),
          async () => (await source.readBytes(packPath)) ?? new Uint8Array()
        );
        if (reader) packReaders.push(reader);
      }
    }
  }

  const objectCache = new Map<string, { type: number; data: Uint8Array } | null>();

  async function readObject(sha: string): Promise<{ type: number; data: Uint8Array } | null> {
    if (objectCache.has(sha)) return objectCache.get(sha)!;

    // Try loose object first
    const loosePath = `objects/${sha.slice(0, 2)}/${sha.slice(2)}`;
    const looseBytes = await source.readBytes(loosePath);
    if (looseBytes) {
      try {
        const raw = await zlibInflate(looseBytes);
        const nulIdx = raw.indexOf(0);
        if (nulIdx > 0) {
          const header = textDecoder.decode(raw.subarray(0, nulIdx));
          const spaceIdx = header.indexOf(' ');
          const typeName = spaceIdx > 0 ? header.slice(0, spaceIdx) : header;
          const type = typeName === 'commit' ? 1 : typeName === 'tag' ? 4 : 0;
          if (type > 0) {
            const obj = { type, data: raw.subarray(nulIdx + 1) };
            objectCache.set(sha, obj);
            return obj;
          }
        }
      } catch {
        // Fallback to packfiles below
      }
    }

    // Try packfiles
    for (const pack of packReaders) {
      const off = pack.shaToOffset.get(sha);
      if (off !== undefined) {
        const obj = await readPackObjectAtOffset(pack, off, readObject);
        if (obj) {
          objectCache.set(sha, obj);
          return obj;
        }
      }
    }

    objectCache.set(sha, null);
    return null;
  }

  async function resolveCommitSha(sha: string, depth = 0): Promise<string | null> {
    if (depth > 8) return null;
    const obj = await readObject(sha);
    if (!obj) return null;
    if (obj.type === 1) return sha;
    if (obj.type === 4) {
      const target = parseTagTarget(textDecoder.decode(obj.data));
      if (target) return resolveCommitSha(target, depth + 1);
    }
    return null;
  }

  // Peel annotated tags
  const resolvedTags: Record<string, string> = {};
  for (const [tName, tSha] of Object.entries(tags)) {
    const cid = await resolveCommitSha(tSha);
    if (cid) resolvedTags[tName] = cid;
  }

  // 5. BFS backwards from all branch/tag/HEAD tips to collect commit objects
  const startShas = new Set<string>([
    ...Object.values(branches),
    ...Object.values(resolvedTags),
  ]);
  if (headSha) startShas.add(headSha);

  const rawCommits = new Map<string, RawCommit>();
  const queue = Array.from(startShas);
  const visited = new Set<string>();
  const hardWalkLimit = Math.max(maxCommits * 3, 600);

  while (queue.length > 0 && rawCommits.size < hardWalkLimit) {
    const sha = queue.shift()!;
    if (!sha || visited.has(sha)) continue;
    visited.add(sha);

    const obj = await readObject(sha);
    if (!obj || obj.type !== 1) continue;

    const parsed = parseCommitBody(sha, textDecoder.decode(obj.data));
    rawCommits.set(sha, parsed);
    for (const p of parsed.parentHashes) {
      if (!visited.has(p)) queue.push(p);
    }
  }

  if (rawCommits.size === 0) {
    throw new Error(
      'Не удалось прочитать коммиты из выбранной папки. Убедитесь, что выбрали корень проекта (с папкой .git) или саму папку .git.'
    );
  }

  return buildRepoStateFromRawCommits({
    repoName: source.repoName,
    rawCommits,
    fullBranches: branches,
    fullTags: resolvedTags,
    headBranch,
    headSha,
    maxCommits,
    sourceLabel: 'Папка .git',
  });
}

/**
 * Fallback importer for `git log --all --date-order --pretty=format:"%H|%P|%D|%at|%an|%s"`.
 */
export function importFromGitLogText(rawText: string, maxCommits = 150): ImportedRepoResult {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    throw new Error('Поле пустое. Вставьте вывод команды git log.');
  }

  const rawCommits = new Map<string, RawCommit>();
  const fullBranches: Record<string, string> = {};
  const fullTags: Record<string, string> = {};
  let headBranch: string | null = null;
  let headSha: string | null = null;

  for (const line of lines) {
    const parts = line.split('|');
    if (parts.length < 2) continue;

    const fullHash = parts[0].trim();
    if (!/^[0-9a-f]{6,40}$/i.test(fullHash)) continue;

    const parentHashes = (parts[1] ?? '')
      .trim()
      .split(/\s+/)
      .filter((p) => /^[0-9a-f]{6,40}$/i.test(p));
    const refsPart = (parts[2] ?? '').trim();
    const timestamp = parseInt((parts[3] ?? '0').trim(), 10) || 0;
    const author = (parts[4] ?? '').trim();
    const message = parts.slice(5).join('|').trim() || '(без сообщения)';

    rawCommits.set(fullHash, { fullHash, parentHashes, author, timestamp, message });

    if (refsPart) {
      for (const token of refsPart.split(',')) {
        const ref = token.trim();
        if (!ref) continue;
        if (ref.startsWith('HEAD -> ')) {
          const bName = ref.slice('HEAD -> '.length).trim();
          fullBranches[bName] = fullHash;
          headBranch = bName;
          headSha = fullHash;
        } else if (ref === 'HEAD') {
          headSha = fullHash;
        } else if (ref.startsWith('tag: ')) {
          fullTags[ref.slice(5).trim()] = fullHash;
        } else if (!ref.endsWith('/HEAD')) {
          fullBranches[ref] = fullHash;
        }
      }
    }
  }

  if (rawCommits.size === 0) {
    throw new Error(
      'Формат не распознан. Выполните точную команду git log --all --date-order --pretty=format:"%H|%P|%D|%at|%an|%s" и вставьте результат.'
    );
  }

  if (!headSha && Object.keys(fullBranches).length === 0) {
    const first = Array.from(rawCommits.keys())[0];
    fullBranches['main'] = first;
    headBranch = 'main';
    headSha = first;
  }

  return buildRepoStateFromRawCommits({
    repoName: 'Импорт из git log',
    rawCommits,
    fullBranches,
    fullTags,
    headBranch,
    headSha,
    maxCommits,
    sourceLabel: 'git log',
  });
}

function buildRepoStateFromRawCommits(params: {
  repoName: string;
  rawCommits: Map<string, RawCommit>;
  fullBranches: Record<string, string>;
  fullTags: Record<string, string>;
  headBranch: string | null;
  headSha: string | null;
  maxCommits: number;
  sourceLabel: string;
}): ImportedRepoResult {
  const { repoName, rawCommits, fullBranches, fullTags, headBranch, headSha, maxCommits, sourceLabel } = params;

  // Pick newest N commits if repo exceeds limit
  const sortedNewestFirst = Array.from(rawCommits.values()).sort((a, b) => b.timestamp - a.timestamp);
  const sliced =
    maxCommits > 0 && sortedNewestFirst.length > maxCommits
      ? sortedNewestFirst.slice(0, maxCommits)
      : sortedNewestFirst;

  const includedFull = new Set(sliced.map((c) => c.fullHash));

  // Build unique short hashes (7 chars, expanding if needed)
  const fullToShort = new Map<string, string>();
  const usedShort = new Set<string>();
  for (const c of sliced) {
    let len = 7;
    let short = c.fullHash.slice(0, len);
    while (usedShort.has(short) && len < c.fullHash.length) {
      len++;
      short = c.fullHash.slice(0, len);
    }
    fullToShort.set(c.fullHash, short);
    usedShort.add(short);
  }

  // Assign stable branchOrigin by walking first-parent chains (main/master first!)
  const originByFull = new Map<string, string>();
  const branchEntries = Object.entries(fullBranches).sort(([a], [b]) => {
    if (a === 'main' || a === 'master') return -1;
    if (b === 'main' || b === 'master') return 1;
    if (a === headBranch) return -1;
    if (b === headBranch) return 1;
    return a.localeCompare(b);
  });

  for (const [bName, tip] of branchEntries) {
    let cur: string | undefined = tip;
    const seen = new Set<string>();
    while (cur && includedFull.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      if (!originByFull.has(cur)) {
        originByFull.set(cur, bName);
      }
      cur = rawCommits.get(cur)?.parentHashes[0];
    }
  }

  // Oldest first for monotonic seq ordering
  const chronological = [...sliced].sort((a, b) => a.timestamp - b.timestamp);
  const commits: Record<string, CommitNode> = {};
  let seq = 1;

  for (const rc of chronological) {
    const id = fullToShort.get(rc.fullHash)!;
    const parentIds = rc.parentHashes
      .filter((p) => includedFull.has(p))
      .map((p) => fullToShort.get(p)!);

    commits[id] = {
      id,
      fullHash: rc.fullHash,
      message: rc.message,
      parentIds,
      branchOrigin: originByFull.get(rc.fullHash) ?? headBranch ?? 'main',
      seq: seq++,
      kind: rc.parentHashes.length >= 2 ? 'merge' : 'normal',
      author: rc.author || undefined,
      date: formatDate(rc.timestamp) || undefined,
    };
  }

  // Map branches & tags that fall inside our included commit slice
  const branches: Record<string, string> = {};
  for (const [bName, tip] of Object.entries(fullBranches)) {
    if (includedFull.has(tip)) {
      branches[bName] = fullToShort.get(tip)!;
    }
  }

  if (Object.keys(branches).length === 0) {
    const fallbackTip = chronological[chronological.length - 1];
    const fallbackName = headBranch || 'main';
    branches[fallbackName] = fullToShort.get(fallbackTip.fullHash)!;
  }

  const tags: Record<string, string> = {};
  for (const [tName, tip] of Object.entries(fullTags)) {
    if (includedFull.has(tip)) {
      tags[tName] = fullToShort.get(tip)!;
    }
  }

  const head =
    headBranch && branches[headBranch]
      ? ({ type: 'branch', name: headBranch } as const)
      : headSha && includedFull.has(headSha)
      ? ({ type: 'detached', commitId: fullToShort.get(headSha)! } as const)
      : ({ type: 'branch', name: Object.keys(branches)[0] } as const);

  return {
    repoName,
    state: {
      commits,
      branches,
      tags,
      head,
      seqCounter: seq,
    },
    totalCommitsFound: rawCommits.size,
    importedCommitCount: chronological.length,
    branchCount: Object.keys(branches).length,
    sourceLabel,
  };
}
