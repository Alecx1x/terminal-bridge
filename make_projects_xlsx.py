# Builds a clean, consistently-structured overview workbook of all Claude Code projects.
# One Overview dashboard sheet + one identically-templated sheet per project.
# Data comes from projects_data.py (single source of truth, shared with make_hub.py).
import math
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from projects_data import SECTIONS, PROJECTS

# ---------- palette ----------
NAVY   = "1F2A44"
BLUE   = "2E5496"
BAND   = "D9E1F2"   # section band fill
LABEL  = "EEF2FA"   # label cell fill
ALT    = "F7F9FD"
RED    = "C00000"
GREEN  = "2E7D32"
LINE   = "C9D2E3"

thin   = Side(style="thin", color=LINE)
BORDER = Border(left=thin, right=thin, top=thin, bottom=thin)

F_TITLE   = Font(name="Calibri", bold=True, size=16, color="FFFFFF")
F_SUB     = Font(name="Calibri", italic=True, size=10, color="FFFFFF")
F_BAND    = Font(name="Calibri", bold=True, size=11, color=NAVY)
F_LABEL   = Font(name="Calibri", bold=True, size=10, color=NAVY)
F_VAL     = Font(name="Calibri", size=10, color="222222")
F_TUNNEL  = Font(name="Calibri", bold=True, size=11, color=RED)
F_NOTUN   = Font(name="Calibri", size=10, color=GREEN)
F_LINK    = Font(name="Calibri", size=10, color="1155CC", underline="single")
F_NAV     = Font(name="Calibri", bold=True, size=9, color="1155CC", underline="single")

WRAP  = Alignment(wrap_text=True, vertical="top")
CTR   = Alignment(horizontal="center", vertical="center", wrap_text=True)
LV    = Alignment(horizontal="left", vertical="center")


def primary_link(p):
    if p["tunnel"]:
        return p["live"]
    if p["live"] and not p["live"].lower().startswith(("no ", "local", "open", "n/a")):
        return p["live"]
    return p["live"]


def est_height(value, width_chars=98):
    txt = str(value)
    lines = 0
    for seg in txt.split("\n"):
        lines += max(1, math.ceil((len(seg) + 1) / width_chars))
    return max(16, lines * 14 + 4)


wb = openpyxl.Workbook()

# =================== OVERVIEW SHEET ===================
ov = wb.active
ov.title = "Overview"
ov.sheet_properties.tabColor = NAVY
ov.sheet_view.showGridLines = False
headers = ["Project", "Tab", "Category", "Status", "Primary link", "Tunnel?", "CLAUDE.md"]
last = len(headers)

ov.merge_cells(start_row=1, start_column=1, end_row=1, end_column=last)
c = ov.cell(1, 1, "Claude Code Projects — Overview")
c.font = F_TITLE; c.fill = PatternFill("solid", fgColor=NAVY); c.alignment = Alignment(vertical="center", indent=1)
ov.row_dimensions[1].height = 30
ov.merge_cells(start_row=2, start_column=1, end_row=2, end_column=last)
c = ov.cell(2, 1, "Generated via Terminal Bridge.   Click a project name to jump to its sheet.   "
                  "TUNNEL = reachable via a TEMPORARY Cloudflare quick-tunnel whose URL changes every launch.")
c.font = F_SUB; c.fill = PatternFill("solid", fgColor=BLUE); c.alignment = Alignment(vertical="center", indent=1)
ov.row_dimensions[2].height = 18

HR = 4
for col, h in enumerate(headers, 1):
    cell = ov.cell(HR, col, h)
    cell.fill = PatternFill("solid", fgColor=NAVY); cell.font = Font(bold=True, color="FFFFFF", size=10)
    cell.alignment = CTR; cell.border = BORDER
ov.row_dimensions[HR].height = 20

r = HR + 1
for i, p in enumerate(PROJECTS):
    fill = PatternFill("solid", fgColor=ALT) if i % 2 else None
    cell = ov.cell(r, 1, p["name"])
    cell.hyperlink = f"#'{p['sheet']}'!A1"; cell.font = F_LINK; cell.alignment = WRAP; cell.border = BORDER
    if fill: cell.fill = fill
    vals = [p["tab"], p["category"], p["status"], primary_link(p)]
    for j, v in enumerate(vals, start=2):
        cell = ov.cell(r, j, v); cell.font = F_VAL; cell.alignment = WRAP; cell.border = BORDER
        if fill: cell.fill = fill
    cell = ov.cell(r, 6)
    if p["tunnel"]:
        cell.value = "TUNNEL"; cell.font = F_TUNNEL
    else:
        cell.value = "No"; cell.font = F_NOTUN
    cell.alignment = CTR; cell.border = BORDER
    if fill: cell.fill = fill
    cell = ov.cell(r, 7, p["claudemd"]); cell.font = F_VAL; cell.alignment = CTR; cell.border = BORDER
    if fill: cell.fill = fill
    ov.row_dimensions[r].height = max(16, est_height(p["category"], 22))
    r += 1

for col, w in zip(range(1, last+1), [24, 16, 22, 22, 46, 10, 11]):
    ov.column_dimensions[get_column_letter(col)].width = w
ov.freeze_panes = "A5"
ov.print_options.horizontalCentered = True
ov.page_setup.orientation = "landscape"; ov.page_setup.fitToWidth = 1

# =================== PER-PROJECT SHEETS (identical template) ===================
def build_project_sheet(p):
    ws = wb.create_sheet(p["sheet"])
    ws.sheet_view.showGridLines = False
    ws.sheet_properties.tabColor = RED if p["tunnel"] else BLUE
    ws.column_dimensions["A"].width = 24
    ws.column_dimensions["B"].width = 100
    ws.column_dimensions["C"].width = 14

    ws.merge_cells("A1:B1")
    t = ws.cell(1, 1, p["name"]); t.font = F_TITLE
    t.fill = PatternFill("solid", fgColor=NAVY); t.alignment = Alignment(vertical="center", indent=1)
    ws.cell(1, 1).border = BORDER
    nav = ws.cell(1, 3, "↩ Overview"); nav.hyperlink = "#'Overview'!A1"; nav.font = F_NAV; nav.alignment = CTR
    ws.row_dimensions[1].height = 28

    ws.merge_cells("A2:B2")
    s = ws.cell(2, 1, f"{p['category']}    •    Status: {p['status']}")
    s.font = F_SUB; s.fill = PatternFill("solid", fgColor=BLUE); s.alignment = Alignment(vertical="center", indent=1)
    ws.row_dimensions[2].height = 18

    ws.merge_cells("A3:B3")
    badge = ws.cell(3, 1)
    if p["tunnel"]:
        badge.value = "⚠  TUNNEL — TEMPORARY public URL (rotates every launch)"
        badge.font = F_TUNNEL; badge.fill = PatternFill("solid", fgColor="FDECEC")
    else:
        badge.value = "No public tunnel (permanent host or local only)"
        badge.font = F_NOTUN; badge.fill = PatternFill("solid", fgColor="EAF4EC")
    badge.alignment = Alignment(vertical="center", indent=1)
    ws.row_dimensions[3].height = 18

    row = 5
    for si, (sec_title, fields) in enumerate(SECTIONS, 1):
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=2)
        b = ws.cell(row, 1, f"{si} · {sec_title}"); b.font = F_BAND
        b.fill = PatternFill("solid", fgColor=BAND); b.alignment = Alignment(vertical="center", indent=1)
        b.border = BORDER
        ws.cell(row, 2).border = BORDER
        ws.row_dimensions[row].height = 19
        row += 1
        for label, key in fields:
            lc = ws.cell(row, 1, label); lc.font = F_LABEL
            lc.fill = PatternFill("solid", fgColor=LABEL); lc.alignment = WRAP; lc.border = BORDER
            val = p.get(key, "")
            vc = ws.cell(row, 2, val); vc.alignment = WRAP; vc.border = BORDER
            if key in ("live", "lan") and isinstance(val, str) and "http" in val:
                vc.font = F_LINK
            elif key == "tunnel_detail" and p["tunnel"]:
                vc.font = Font(name="Calibri", size=10, color=RED)
            elif key == "claudemd":
                vc.font = Font(name="Calibri", bold=True, size=10,
                               color=(GREEN if str(val).startswith("Yes") else "B36B00"))
            else:
                vc.font = F_VAL
            ws.row_dimensions[row].height = est_height(val)
            row += 1
        row += 1

    ws.freeze_panes = "A5"
    ws.print_options.horizontalCentered = True
    ws.page_setup.orientation = "portrait"; ws.page_setup.fitToWidth = 1
    return ws

for p in PROJECTS:
    build_project_sheet(p)

# ---------- save ----------
out = r"C:\Users\socia\Desktop\Claude-Projects-Overview.xlsx"
try:
    wb.save(out)
except PermissionError:
    out = r"C:\Users\socia\Desktop\Claude-Projects-Overview-v2.xlsx"
    wb.save(out)
print("saved:", out)
print("sheets:", wb.sheetnames)
