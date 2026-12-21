"""Generate synthetic inputs without overwriting existing files."""
from pathlib import Path
from openpyxl import Workbook
from center import COLUMNS, FILES
from pricing import FIELDS

folder = Path(__file__).parent / 'inputs'
folder.mkdir(exist_ok=True)

def sample(name, headers, row):
    path = folder / name
    if path.exists():
        return
    book = Workbook()
    book.active.append(list(headers))
    book.active.append(row)
    book.save(path)

sample(FILES['stores'], COLUMNS['stores'], ['001', '示例中心店', '示例一区'])
sample(FILES['people'], COLUMNS['people'], ['demo_manager', '示例店长', '店长', '示例中心店'])
sample('示例定价.xlsx', FIELDS.values(), ['水果', 'A', '01234', '示例苹果', '斤', 10, '10%'])
