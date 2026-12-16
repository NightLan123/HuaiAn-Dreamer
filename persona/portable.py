"""Bounded transport for one subject. Existing Store and model validators remain authoritative."""
import gzip
import hashlib
import json
import zlib

from .common import dumps, PROVIDER_FIELDS

MAX_JSON = 128_000_000
MAX_PACK = 64_000_000


def encode(snapshot, compressed=False):
    raw = dumps(snapshot).encode()
    if len(raw) > MAX_JSON:
        raise ValueError('此角色备份超过 128 MB。请退出程序后复制整个数据目录，保留所有数据库及附属文件。')
    if compressed:
        zipped = gzip.compress(raw, compresslevel=1, mtime=0)
        if len(zipped) <= MAX_JSON:
            return zipped
    return raw


def decode(raw):
    if raw.startswith(b'\x1f\x8b'):
        stream = zlib.decompressobj(16 + zlib.MAX_WBITS)
        try:
            raw = stream.decompress(raw, MAX_JSON + 1)
        except zlib.error:
            raise ValueError('压缩备份损坏，校验失败，未恢复。') from None
        if not stream.eof or stream.unused_data or stream.unconsumed_tail:
            raise ValueError('备份不完整、含多余数据或解压后超过 128 MB。')
    if len(raw) > MAX_JSON:
        raise ValueError('备份超过 128 MB。')
    try:
        snap = json.loads(raw.decode('utf-8-sig'))
        if not isinstance(snap, dict) or snap.get('format') != 'persona-dialogue':
            raise ValueError
        tables = snap['tables']
        meta = {r['key']: r['value'] for r in tables['meta']}
        target = json.loads(meta['identity'])['id']
        name = json.loads(meta.get('pmm_profile', '{}')).get('name', '未命名')
        info = dict(sha256=hashlib.sha256(raw).hexdigest(), target=target,
                    name=name, messages=len(tables['messages']), memories=len(tables['memories']),
                    exported_at=snap.get('exported_at'), size=len(raw))
        return snap, info
    except (ValueError, KeyError, AttributeError, TypeError, RecursionError):
        raise ValueError('请选择槐安完整备份（JSON 或 JSON.GZ）。人格包请从角色管理导入。') from None


def check_target(app, info):
    target = info['target']
    exists = any(row['id'] == target for row in app.subjects.catalog['items'])
    if exists and app.subjects.catalog['active'] != target:
        raise ValueError('目标角色已在本机，请先切换至该角色。若在回收站，请先移出。')
    return {**info, 'overwrite': exists}


def quick_setup(app, body):
    if body.get('persona_id') != app.subjects.catalog['active']:
        raise ValueError('角色已切换，请重新打开设置。')
    patch = {'economy': body['economy']}
    if body.get('only_budget') is not True:
        if not isinstance(body.get('model'), str) or not body['model'].strip():
            raise ValueError('请填写模型名称')
        patch.update({k: body[k] for k in ('model', 'provider', 'base_url', 'api_key')})
        old = app.config.get()
        if old['provider'] != patch['provider'] or old['base_url'] != patch['base_url']:
            patch.update(auth_mode='auto', extra_headers={}, extra_body={}, controller_model='')
        # Resolve retained credentials after the origin-change guard, once on the server.
        effective = app.config.update(patch, commit=False)
        patch.update(pmm={'api': {k: effective[k] for k in PROVIDER_FIELDS}},
                     pmm281={'b_share_a': True})
    return app.configure(patch)
