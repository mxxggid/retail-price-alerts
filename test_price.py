import unittest
from audit import compare

class PriceTests(unittest.TestCase):
    def test_unit_and_threshold(self):
        product = dict(unit='斤', cap='11')
        for price, qty, unit, expected in [
            (22, 1, '公斤', '正常'),
            (23, 1, '公斤', '超限'),
            (23, 0, '公斤', '销量待核实'),
            (23, 1, '盒', '单位待核实'),
        ]:
            sale = dict(item_price=price, total_num=qty, unit=unit)
            self.assertEqual(compare(product, sale)[0], expected)
        self.assertEqual(compare(product, None)[0], '无记录')
