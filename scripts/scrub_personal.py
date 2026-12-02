#!/usr/bin/env python3
"""Remove named individuals' contact details from the public site data.

The site and repository are public. Team inboxes, switchboards and official notice links stay;
named people's email addresses, mobile numbers and names attached to them are removed.

  python3 build/scrub_personal.py           rewrite the public JSON files in place
  python3 build/scrub_personal.py --check   exit 1 if anything personal is still present
  --root DIR         scan another checkout (default: this repo, or site/ in the workspace layout)
  --recursive        include JSON in subfolders (node_modules and .git are skipped)

daily_sync.sh runs it after every rebuild, so a regenerated workbook export cannot put the
details back. The Deals repo carries a copy at scripts/scrub_personal.py.
"""
import glob, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if os.path.isdir(os.path.join(ROOT, 'site')):  # workspace layout: build/ beside site/
    ROOT = os.path.join(ROOT, 'site')
REMOVED = 'Named contact removed from the public site; see the linked source'

# Words that mark a team or role inbox rather than a person (first.last@ style addresses are people).
GENERIC = set('''properties portfolio procurementunit commercial renewal contract contracts homelessness homeless
team support procurement private renting refugee resettlement livingplus bd housing options advice reception
hc sc referrals nightstop aasc enquiries enquiry info lettings landlord landlords partnerships partnership leasing
accommodation admin office help general business development sales service services tenders tender
auction auctions property rentals newhomes customerservices mail contact accounts lettings'''.split())
EMAIL = re.compile(r'\b([A-Za-z0-9]+(?:[._-][A-Za-z0-9]+)+)@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)')
# UK mobiles in any common spacing. Never inside IDs, URLs or decimals: the neighbours must not be word, path or number characters.
MOBILE = re.compile(r'(?<![\w./=?&#-])(?:\+44\s?(?:\(0\)\s?)?7|07)(?:[\s-]?\d){9}(?![\w-])')


def personal_email(local):
    tokens = [t.lower() for t in re.split(r'[._-]', local)]
    return len(tokens) >= 2 and all(t.isalpha() for t in tokens) and not any(t in GENERIC for t in tokens)


def names_from_email(local):
    tokens = re.split(r'[._-]', local)
    return [' '.join(t.capitalize() for t in tokens)] if len(tokens) == 2 else []


class Scrubber:
    def __init__(self):
        self.names = set()
        self.count = 0

    def note_name(self, name):
        name = (name or '').strip()
        if name == REMOVED or 'removed' in name.lower():
            return
        if len(name.split()) >= 2 and not re.search(r'team|unit|desk|office|council|ltd|limited|llp|group|partnership|service|quarter|campus|enterprise|regeneration|centre|trust|homes|housing|project', name, re.I):
            self.names.add(name)

    # Pass 1: structured contacts and the workbook Contacts sheet; collect the names being removed.
    def contact(self, c):
        email, phone = str(c.get('email') or ''), str(c.get('phone') or '')
        if c.get('name') == REMOVED and not email and not MOBILE.search(phone):
            return  # already scrubbed
        m = EMAIL.search(email)
        is_person = bool(m and personal_email(m.group(1))) or str(c.get('contact_type', '')).lower() == 'named individual'
        if MOBILE.search(phone):
            c['phone'] = ''
            self.count += 1
        if is_person:
            if m:
                [self.note_name(n) for n in names_from_email(m.group(1))]
            self.note_name(c.get('name'))
            c['name'] = REMOVED
            c['email'] = ''
            if str(c.get('url') or '').lower().startswith('mailto:'):
                c['url'] = ''
            if MOBILE.search(str(c.get('phone') or '')):
                c['phone'] = ''
            self.count += 1

    def sheet(self, sheet):
        cols = [str(c).lower() for c in sheet.get('columns', [])]
        idx = lambda *keys: next((i for i, c in enumerate(cols) if any(k in c for k in keys)), None)
        i_name, i_mail, i_phone, i_type = idx('name / team', 'contact name', 'name'), idx('email'), idx('phone'), idx('contact type')
        if i_mail is None and i_type is None:
            return
        for row in sheet.get('rows', []):
            get = lambda i: str(row[i]) if i is not None and i < len(row) and row[i] is not None else ''
            m = EMAIL.search(get(i_mail))
            if get(i_name) == REMOVED and not m:
                continue  # already scrubbed
            if get(i_type).lower() == 'named individual' or (m and personal_email(m.group(1))):
                if m:
                    [self.note_name(n) for n in names_from_email(m.group(1))]
                if i_name is not None and i_name < len(row):
                    self.note_name(get(i_name))
                    row[i_name] = REMOVED
                for i in (i_mail, i_phone):
                    if i is not None and i < len(row) and row[i]:
                        row[i] = ''
                self.count += 1

    def structured(self, node):
        if isinstance(node, dict):
            if 'contacts' in node and isinstance(node['contacts'], list):
                for c in node['contacts']:
                    if isinstance(c, dict):
                        self.contact(c)
            if isinstance(node.get('contact'), dict):
                self.contact(node['contact'])
            if 'columns' in node and 'rows' in node:
                self.sheet(node)
            for v in node.values():
                self.structured(v)
        elif isinstance(node, list):
            for v in node:
                self.structured(v)

    # Pass 2: free text anywhere (notes, access routes, evidence cells).
    def text(self, s):
        def mail(m):
            if personal_email(m.group(1)):
                [self.note_name(n) for n in names_from_email(m.group(1))]
                self.count += 1
                return '[named contact removed]'
            return m.group(0)
        out = EMAIL.sub(mail, s)
        out, n = MOBILE.subn('[mobile removed]', out)
        self.count += n
        for name in sorted(self.names, key=len, reverse=True):
            out, n = re.subn(r'\b' + re.escape(name) + r'\b', '[name removed]', out, flags=re.I)
            self.count += n
        return out

    def walk(self, node):
        if isinstance(node, dict):
            out = {}
            for k, v in node.items():
                # A phone field holding only a mobile becomes blank, so no page builds a tel: link to placeholder text.
                if isinstance(v, str) and re.fullmatch(r'(?:phone|mobile|tel|telephone)', str(k), re.I) and MOBILE.fullmatch(v.strip()):
                    self.count += 1
                    out[k] = ''
                else:
                    out[k] = self.walk(v)
            return out
        if isinstance(node, list):
            return [self.walk(v) for v in node]
        if isinstance(node, str):
            return self.text(node)
        return node


RECURSIVE = False


def public_files():
    if not RECURSIVE:
        return sorted(glob.glob(os.path.join(ROOT, '*.json')))
    out = []
    for base, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in ('.git', 'node_modules')]
        out += [os.path.join(base, f) for f in files if f.endswith('.json')]
    return sorted(out)


def findings(data):
    hits = []
    def walk(node):
        if isinstance(node, dict):
            for v in node.values():
                walk(v)
        elif isinstance(node, list):
            for v in node:
                walk(v)
        elif isinstance(node, str):
            hits.extend(m.group(0) for m in EMAIL.finditer(node) if personal_email(m.group(1)))
            hits.extend(m.group(0) for m in MOBILE.finditer(node))
    walk(data)
    return hits


def main(argv):
    global ROOT, RECURSIVE
    if '--root' in argv:
        ROOT = os.path.abspath(argv[argv.index('--root') + 1])
    RECURSIVE = '--recursive' in argv
    check = '--check' in argv
    files = public_files()
    loaded = {f: json.load(open(f, encoding='utf-8')) for f in files}
    if check:
        bad = {os.path.relpath(f, ROOT): findings(d) for f, d in loaded.items()}
        bad = {k: v for k, v in bad.items() if v}
        for k, v in bad.items():
            print('personal contact details in', k + ':', len(v), '(e.g. ' + v[0][:4] + '...)')
        return 1 if bad else 0
    s = Scrubber()
    originals = {f: json.dumps(d, sort_keys=True) for f, d in loaded.items()}
    for d in loaded.values():
        s.structured(d)  # collect names first so pass 2 can remove them everywhere
    for f, d in loaded.items():
        clean = s.walk(d)
        if json.dumps(clean, sort_keys=True) == originals[f]:
            continue
        with open(f, encoding='utf-8') as fh:
            original = fh.read()
        m = re.match(r'[\[{]\n( +)["\[{]', original)
        indent = len(m.group(1)) if m else None
        out = json.dumps(clean, ensure_ascii=False, indent=indent, separators=None if indent else (',', ':'))
        with open(f, 'w', encoding='utf-8') as fh:
            fh.write(out + ('\n' if original.endswith('\n') else ''))
        print('scrubbed', os.path.relpath(f, ROOT))
    total = s.count
    print('removed', total, 'personal details;', len(s.names), 'names')
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
