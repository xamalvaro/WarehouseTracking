# 0002: No customer details on the map; project settings stay out of git
Status: accepted (Alvaro's standing rules)
Context: Coworkers' phones show the map, screenshots get shared, and the repository may be shown to others.
Decision: No customer names, addresses or photos are stored or shown (photos were removed). Items are known by job number, PO and type. `src/firebase.js` holds the project settings and is listed in `.gitignore`; `src/firebase.example.js` is the template.
Consequences: Easy: the map and the repo can be shown to anyone. Hard: finding a customer's goods needs the job number; each computer that builds the site needs its own `src/firebase.js` (missing or empty → the sign-in card says so).
