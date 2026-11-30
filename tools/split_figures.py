#!/usr/bin/env python3
"""Split qb/data/figures.json into one small file per question, qb/data/figs/<question>.json
(with that question's extra figures "id#2", "id#3" ... in the same file), plus qb/data/figs/index.json
(the list of those files). The site loads only the figures of the questions it is showing,
instead of every figure at once.

Run it after anything that changes figures.json (import_theory.py, shrink_figures.py). Safe to re-run.
Usage: python3 tools/split_figures.py [qb/data/figures.json]
"""
import json, os, re, sys


def chunk_of(fig_id):
    """Same rule as figChunkOf() in teacher.js: drop "#2", then make the question id file-safe."""
    return re.sub(r'[^A-Za-z0-9-]+', '_', re.sub(r'#\d+$', '', fig_id))


def main(path):
    figs = json.load(open(path, encoding='utf-8'))
    out_dir = os.path.join(os.path.dirname(path), 'figs')
    os.makedirs(out_dir, exist_ok=True)
    chunks = {}
    for k, v in figs.items():
        chunks.setdefault(chunk_of(k), {})[k] = v
    for name in os.listdir(out_dir):   # remove files of questions that no longer have figures
        if name.endswith('.json') and name != 'index.json' and name[:-5] not in chunks:
            os.remove(os.path.join(out_dir, name))
    for c, m in chunks.items():
        with open(os.path.join(out_dir, c + '.json'), 'w', encoding='utf-8') as f:
            json.dump(m, f, ensure_ascii=False, separators=(',', ':'))
    with open(os.path.join(out_dir, 'index.json'), 'w', encoding='utf-8') as f:
        json.dump(sorted(chunks), f, separators=(',', ':'))
    print(f'{len(figs)} figures -> {len(chunks)} files in {out_dir}')


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'qb/data/figures.json')
