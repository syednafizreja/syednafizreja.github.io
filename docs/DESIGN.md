# Design note

The site is a personal computational research studio. The visual base is a blue-black studio ground (`#0A121C`), cyan for the working accent, and brass only where a second meaning is needed. A fixed wash and a line field sit behind the type. The line field drifts, bends toward the pointer, and drifts again when the pointer stops. Type is Plus Jakarta Sans for display, Inter for reading, and JetBrains Mono for coordinates, status, and metadata.

The homepage is not one template. `src/data/home.json` lists the sections. `src/pages/index.astro` renders the matching component from `src/components/home/`. Project cards read the project collection. Publication rows read the publication collection. There is no second database of findings.

The hero mesh is the ShellForm cell, drawn as a lit shell on four supports. The pointer orbits it. When the pointer stops, the orbit continues. The caption says the height change comes from the file. It is not a new result. ShellForm's viewer still loads only on request.

Diagrams in the research map are labelled as diagrams. Calculated figures come from `src/assets/`.

Routes are unchanged. The menu points at Work, Research, Publications, About, and CV. Contact stays a button. Education is linked from the About band, the About page, and the footer.
