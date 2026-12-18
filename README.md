# Equip Flow (Yard Check Log)

A web app for a rental center to track large equipment (LE) and the daily paperwork around it.

## Features
- **Yard checks**: log every LE unit as Available, Rented or Out of Service at opening (AM) and closing (PM). Edit past checks, browse by week, and print a weekly sheet.
- **Dashboard**: most-rented LE this week, weather, and alerts for missing yard checks, rental count discrepancies, overdue truck inspections, Penske submissions to confirm, and markdowns to review.
- **Large equipment stats**: estimated rental revenue, top and bottom units, downtime losses. Export to PDF or CSV.
- **Monthly pickup truck inspections**: Load N Go and rental pickup checklists with PDF export.
- **Penske check-in/out**: hikers submit truck drop-offs and pick-ups on `penske_form.html`; associates confirm them in the app.
- **Markdowns**: associates log each markdown (date, rental agreement #, reason, amount). The manager reviews the week, marks each one valid or not, and flags training issues (equipment not checked, accessories not verified, no operation walkthrough).
- **Weekly 1:1s**: per-associate 1:1 guide with sales and Rental Center metrics, goal highlighting, markdown totals pulled from the markdown log, last week's action items, and a printable copy.
- **Manage assets**: add, edit, deactivate and reorder equipment.

## Tech stack
HTML, CSS and vanilla JavaScript (`assets/js/app.js`, `assets/js/operations.js`), PHP 8 with PDO, MySQL/MariaDB. PDFs use FPDF.

## Setup
1. Create the database and run `database/schema.sql` to create all tables. (The Penske, markdown and 1:1 tables are also created automatically the first time those pages are used.)
2. Set the connection details in `db_connection_info.php`.
3. Optional weather card: copy `app_config.example.php` to `app_config.php` and add your RapidAPI key for "AI Weather by Meteosource". Without it the weather card stays hidden.
4. Serve the folder with PHP (for local work: `php -S localhost:8080`) and open `index.html`.
