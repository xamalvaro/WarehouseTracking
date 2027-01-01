# 2027-01-01: Import catches misspelled customers and empty files
- Asked (Alvaro, QA plan ticket 4, Q6 and Q13): a misspelled customer in an import file became a new customer with its own bill, and an empty file said nothing.
- Done: the check before importing asks "Did you mean …?" once for each name in the file spelled almost like one on the map, or like another new name in the file (the one on more rows is taken as right). Yes changes every row with that name, listed row by row; unanswered stays as typed. An empty file, or headings with no rows, says "This file is empty."
- Merge danger: **two-way door**. Import items only; no database or rules change.
