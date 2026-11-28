
const apps = [
  {
    name: "Sample Calculator",
    category: "Tools",
    description: "A sample Android utility application.",
    version: "1.0.0"
  },
  {
    name: "Sample Game",
    category: "Games",
    description: "A sample mobile gaming application.",
    version: "1.2.0"
  },
  {
    name: "Learning App",
    category: "Education",
    description: "A sample educational application.",
    version: "2.0.0"
  },
  {
    name: "Music Player",
    category: "Entertainment",
    description: "A sample music application.",
    version: "1.5.0"
  }
];

const grid = document.getElementById("appGrid");
const searchInput = document.getElementById("searchInput");
let selectedCategory = "All";

function displayApps() {
  const search = searchInput.value.toLowerCase();

  const filtered = apps.filter(app => {
    const categoryMatch =
      selectedCategory === "All" ||
      app.category === selectedCategory;

    const searchMatch =
      app.name.toLowerCase().includes(search);

    return categoryMatch && searchMatch;
  });

  grid.innerHTML = "";

  if (filtered.length === 0) {
    grid.innerHTML = "<p>No applications found.</p>";
    return;
  }

  filtered.forEach(app => {
    const card = document.createElement("div");
    card.className = "app-card";

    const icon = document.createElement("div");
    icon.className = "app-icon";
    icon.textContent = app.name.charAt(0);

    const title = document.createElement("h3");
    title.textContent = app.name;

    const description = document.createElement("p");
    description.textContent = app.description;

    const version = document.createElement("p");
    version.textContent = "Version: " + app.version;

    const button = document.createElement("button");
    button.className = "details-btn";
    button.textContent = "View details";

    button.addEventListener("click", () => {
      alert(
        app.name +
        "\nCategory: " + app.category +
        "\nVersion: " + app.version +
        "\n\nAPK downloads will be enabled after backend and ad verification setup."
      );
    });

    card.append(icon, title, description, version, button);
    grid.appendChild(card);
  });
}

document.querySelectorAll(".category").forEach(button => {
  button.addEventListener("click", () => {
    document.querySelector(".category.active")
      ?.classList.remove("active");

    button.classList.add("active");
    selectedCategory = button.dataset.category;
    displayApps();
  });
});

searchInput.addEventListener("input", displayApps);

document.getElementById("menuBtn").addEventListener("click", () => {
  document.getElementById("navigation").classList.toggle("show");
});

displayApps();
