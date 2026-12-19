# Duplicate Photo Finder

A website that finds duplicate photos and videos in a folder on your computer (and every folder inside it).

1. Open the website and click **Choose folder**, or **Choose photos** to pick files one by one (works on phones too).
2. Duplicates are shown in groups: **Exact copy** and **Looks the same** (resized or re-saved photos).
   Camera preview files that can't be opened (DJI `.LRF`, GoPro `.THM`) are listed too, ready to delete.
3. Green = keep, red = remove. Click a file to change it.
4. Click **Merge duplicates**, check the list, and press **OK**. One copy of each stays and the
   other copies are deleted from the folder right away.

Scanning works in every browser, phones included. Deleting works on a computer in Chrome, Edge and Opera (Firefox, Safari and phone browsers do not let websites delete files).

Files: `index.html`, `style.css`, `app.js`. Hosted with GitHub Pages (Settings > Pages > Deploy from branch `main`, `/ (root)`).

## Checkpoints

- **v2.0 (2026-12-20)**: working website. Folder or photo picking, exact copies and look-alike photos,
  camera preview files (.LRF/.THM), delete only after OK, live on GitHub Pages.
