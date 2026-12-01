#!/usr/bin/env python3
"""Render static function and localization files from the loc_colors palette."""

import argparse
import re
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent
TEMPLATE_ROOT = ROOT / 'tools' / 'color_templates'
UTILS = ROOT / 'behavior_packs' / 'main-addon-shop_for_ore' / 'scripts' / 'utils.js'
UTF8_BOM = b'\xef\xbb\xbf'
PALETTE_BLOCK = re.compile(
	r'export const loc_colors = Object\.freeze\(\{([\s\S]*?)\n\}\);'
)
PALETTE_ENTRY = re.compile(r'^\s*([a-z_]+):\s*"([^"]+)",?\s*$', re.MULTILINE)
TOKEN = re.compile(r'\{\{loc:([a-z_]+)\}\}')
ANY_TOKEN = re.compile(r'\{\{loc:[^}]*\}\}')


class ColorTemplateError(Exception):
	pass


def load_palette():
	source = UTILS.read_text(encoding='utf-8')
	match = PALETTE_BLOCK.search(source)
	if not match:
		raise ColorTemplateError(f'Palette not found in {UTILS}')
	palette = {}
	for name, value in PALETTE_ENTRY.findall(match.group(1)):
		if len(value) != 2 or not value.startswith('§'):
			raise ColorTemplateError(f'Invalid palette value for {name}: {value!r}')
		code = value[1].lower()
		if code in palette:
			raise ColorTemplateError(f'Duplicate color code §{code}')
		palette[name] = value
	if not palette:
		raise ColorTemplateError('Palette is empty')
	return palette


def template_files():
	if not TEMPLATE_ROOT.exists():
		raise ColorTemplateError(f'Template directory is missing: {TEMPLATE_ROOT}')
	files = sorted(TEMPLATE_ROOT.rglob('*.in'))
	if not files:
		raise ColorTemplateError(f'No templates found in {TEMPLATE_ROOT}')
	return files


def render(data, palette, path):
	bom = data.startswith(UTF8_BOM)
	text_data = data[len(UTF8_BOM):] if bom else data
	try:
		text = text_data.decode('utf-8')
	except UnicodeDecodeError as error:
		raise ColorTemplateError(f'{path}: template is not UTF-8: {error}') from error
	if re.search(r'§[0-9a-z]', text, re.IGNORECASE):
		raise ColorTemplateError(f'{path}: raw formatting code remains outside a color token')

	def replace(match):
		name = match.group(1)
		if name not in palette:
			raise ColorTemplateError(f'{path}: unknown palette token {name}')
		return palette[name]

	output = TOKEN.sub(replace, text)
	if ANY_TOKEN.search(output):
		raise ColorTemplateError(f'{path}: unresolved color token')
	return (UTF8_BOM if bom else b'') + output.encode('utf-8')


def generate(check_only=False):
	palette = load_palette()
	stale = []
	for template in template_files():
		relative = template.relative_to(TEMPLATE_ROOT)
		target = ROOT / relative.with_suffix('')
		expected = render(template.read_bytes(), palette, relative)
		if not target.exists() or target.read_bytes() != expected:
			if check_only:
				stale.append(relative.as_posix())
			else:
				target.parent.mkdir(parents=True, exist_ok=True)
				target.write_bytes(expected)
	if stale:
		raise ColorTemplateError('Generated files are stale: ' + ', '.join(stale))
	return len(template_files())


def from_targets():
	"""Rewrite templates from the game files, replacing each §-code with its palette token."""
	palette = load_palette()
	names = {value: name for name, value in palette.items()}
	templates = template_files()
	for template in templates:
		relative = template.relative_to(TEMPLATE_ROOT)
		data = (ROOT / relative.with_suffix('')).read_bytes()
		bom = data.startswith(UTF8_BOM)
		text = (data[len(UTF8_BOM):] if bom else data).decode('utf-8')

		def replace(match):
			if match.group(0) not in names:
				raise ColorTemplateError(f'{relative}: code {match.group(0)!r} is not in loc_colors')
			return '{{loc:' + names[match.group(0)] + '}}'

		output = re.sub(r'§.', replace, text)
		template.write_bytes((UTF8_BOM if bom else b'') + output.encode('utf-8'))
	return len(templates)


def main():
	parser = argparse.ArgumentParser(description=__doc__)
	mode = parser.add_mutually_exclusive_group()
	mode.add_argument('--check', action='store_true', help='fail if generated files are stale')
	mode.add_argument('--from-targets', action='store_true', help='rebuild templates from the game files')
	args = parser.parse_args()
	try:
		if args.from_targets:
			print(f'ok: {from_targets()} color templates rebuilt from game files')
			return 0
		count = generate(check_only=args.check)
	except (ColorTemplateError, OSError) as error:
		print(f'ERROR: {error}', file=sys.stderr)
		return 1
	print(f'ok: {count} color templates ' + ('match generated files' if args.check else 'rendered'))
	return 0


if __name__ == '__main__':
	raise SystemExit(main())
