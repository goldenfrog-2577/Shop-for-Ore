import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from tools import color_templates
from tools.color_templates import TEMPLATE_ROOT, generate, load_palette, render, template_files


class ColorTemplateTests(unittest.TestCase):
	def test_templates_render_byte_for_byte_to_outputs(self):
		palette = load_palette()
		templates = template_files()
		self.assertEqual(len(templates), 13)
		for template in templates:
			relative = template.relative_to(TEMPLATE_ROOT)
			source = template.read_bytes()
			output = (ROOT / relative.with_suffix('')).read_bytes()
			self.assertEqual(render(source, palette, relative), output, relative.as_posix())
			self.assertEqual(source.startswith(b'\xef\xbb\xbf'), output.startswith(b'\xef\xbb\xbf'))
			self.assertEqual(source.count(b'\r\n'), output.count(b'\r\n'))
			self.assertEqual(source.endswith((b'\r', b'\n')), output.endswith((b'\r', b'\n')))

	def test_check_mode_finds_all_outputs_current(self):
		self.assertEqual(generate(check_only=True), 13)

	def test_from_targets_rebuilds_stale_template(self):
		with tempfile.TemporaryDirectory() as tmp:
			root = Path(tmp)
			templates = root / 'tools' / 'color_templates'
			target = root / 'texts' / 'xx.lang'
			template = templates / 'texts' / 'xx.lang.in'
			template.parent.mkdir(parents=True)
			target.parent.mkdir(parents=True)
			template.write_bytes(b'old')
			target.write_bytes(b'\xef\xbb\xbfa=\xc2\xa7iText\xc2\xa7r\r\n')
			with mock.patch.multiple(color_templates, ROOT=root, TEMPLATE_ROOT=templates, UTILS=color_templates.UTILS):
				self.assertEqual(color_templates.from_targets(), 1)
				self.assertTrue(template.read_bytes().startswith(b'\xef\xbb\xbfa={{loc:'))
				self.assertEqual(color_templates.generate(check_only=True), 1)
				target.write_bytes('a=§zText'.encode('utf-8'))
				with self.assertRaises(color_templates.ColorTemplateError):
					color_templates.from_targets()


if __name__ == '__main__':
	unittest.main()
