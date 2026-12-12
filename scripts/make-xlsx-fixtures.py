"""Generate an Excel-style workbook fixture with openpyxl (independent of our writer)."""
import datetime, sys
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

out = sys.argv[1] if len(sys.argv) > 1 else 'src/modules/grid/__fixtures__/budget.xlsx'
wb = Workbook()
ws = wb.active
ws.title = 'Budget'
ws.append(['Item', 'Qty', 'Price', 'Total', 'Date'])
ws.append(['Paper', 3, 4.5, '=B2*C2', datetime.date(2024, 3, 5)])
ws.append(['Pens', 10, 1.25, '=B3*C3', datetime.date(2024, 3, 6)])
ws.append(['Total', '=SUM(B2:B3)', None, '=SUM(D2:D3)', None])
for c in ws[1]:
    c.font = Font(bold=True, color='FFFFFF')
    c.fill = PatternFill('solid', fgColor='4472C4')
    c.alignment = Alignment(horizontal='center')
ws['C2'].number_format = '"$"#,##0.00'
ws['D4'].number_format = '#,##0.00'
ws['E2'].number_format = 'yyyy-mm-dd'
ws['A4'].border = Border(top=Side(style='medium', color='000000'))
ws.column_dimensions['A'].width = 20
ws.row_dimensions[1].height = 24
ws.merge_cells('A6:C6')
ws['A6'] = 'Merged note'
ws.freeze_panes = 'A2'
ws.auto_filter.ref = 'A1:E3'
ws2 = wb.create_sheet('Summary')
ws2['A1'] = 'Grand total'
ws2['B1'] = '=Budget!D4*2'
ws2['A2'] = '00123'
wb.save(out)
print('wrote', out)
