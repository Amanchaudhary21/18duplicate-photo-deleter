# Duplicate Photo Finder

A website that finds duplicate photos and videos in a folder on your computer (and every folder inside it).

1. Open the website and click **Choose folder**.
2. Duplicates are shown in groups: **Exact copy** and **Looks the same** (resized or re-saved photos).
3. Green = keep, red = remove. Click a file to change it.
4. Click **Merge duplicates**, check the list, and press **OK**. Only then are the extra copies removed
   (by default they are moved to a `_duplicates_trash` folder so you can bring them back).

Works in every browser. Chrome and Edge change the files directly. Other browsers give you a small
`remove-duplicates.bat` file to run inside the folder.

Files: `index.html`, `style.css`, `app.js`. Hosted with GitHub Pages (Settings > Pages > Deploy from branch `main`, `/ (root)`).
