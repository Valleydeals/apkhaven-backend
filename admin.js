
const form = document.getElementById("uploadForm");
const appList = document.getElementById("adminAppList");
const message = document.getElementById("uploadMessage");

let applications = JSON.parse(
  localStorage.getItem("apkhaven_admin_apps") || "[]"
);

function saveApps() {
  localStorage.setItem(
    "apkhaven_admin_apps",
    JSON.stringify(applications)
  );
}

function renderDashboard() {
  document.getElementById("totalApps").textContent =
    applications.length;

  document.getElementById("publishedApps").textContent =
    applications.filter(app => app.published).length;

  document.getElementById("totalDownloads").textContent =
    applications.reduce((sum, app) => sum + app.downloads, 0);

  appList.innerHTML = "";

  applications.forEach(app => {
    const row = document.createElement("tr");

    const name = document.createElement("td");
    name.textContent = app.name;

    const version = document.createElement("td");
    version.textContent = app.version;

    const category = document.createElement("td");
    category.textContent = app.category;

    const action = document.createElement("td");
    const deleteButton = document.createElement("button");

    deleteButton.textContent = "Delete";
    deleteButton.className = "delete-btn";

    deleteButton.addEventListener("click", () => {
      if (!confirm("Remove this demo application?")) return;

      applications = applications.filter(
        item => item.id !== app.id
      );

      saveApps();
      renderDashboard();
    });

    action.appendChild(deleteButton);
    row.append(name, version, category, action);
    appList.appendChild(row);
  });
}

form.addEventListener("submit", function(event) {
  event.preventDefault();

  const name = document.getElementById("appName").value.trim();
  const category = document.getElementById("appCategory").value;
  const version = document.getElementById("appVersion").value.trim();
  const description = document.getElementById("appDescription").value.trim();
  const icon = document.getElementById("appIcon").files[0];
  const apk = document.getElementById("apkFile").files[0];

  if (!name || !category || !version || !description || !icon || !apk) {
    message.textContent = "Please complete all fields.";
    return;
  }

  if (!apk.name.toLowerCase().endsWith(".apk")) {
    message.textContent = "Please select a valid APK file.";
    return;
  }

  if (!["image/png", "image/jpeg", "image/webp"].includes(icon.type)) {
    message.textContent = "Please select a PNG, JPG or WebP icon.";
    return;
  }

  message.style.color = "#c27b00";
  message.textContent =
    "Form validated. Actual APK uploading requires the secure backend, which is our next stage.";

  // Do not store APK binaries in localStorage.
});

renderDashboard();
