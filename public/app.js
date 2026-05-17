const $ = (selector) => document.querySelector(selector);

function riskClass(action) {
  if (action === "block") return "risk block";
  if (action === "hold for owner") return "risk hold";
  return "risk";
}

function render(data) {
  $("#summary").textContent = data.summary;
  $("#model-state").textContent = data.model;
  $("#cards").innerHTML = "";
  $("#actions").innerHTML = "";

  for (const mr of data.mergeRequests) {
    const card = document.createElement("article");
    card.className = "card";
    card.innerHTML = `
      <span>MR !${mr.iid} · ${mr.author}</span>
      <h3>${mr.title}</h3>
      <strong class="${riskClass(mr.action)}">${mr.action} · ${mr.risk}/100</strong>
      <ul>${mr.reasons.map((reason) => `<li>${reason}</li>`).join("") || "<li>No major release risk detected</li>"}</ul>
    `;
    $("#cards").append(card);
  }

  for (const action of data.nextActions) {
    const item = document.createElement("li");
    item.textContent = action;
    $("#actions").append(item);
  }
}

async function run() {
  $("#run").disabled = true;
  $("#status").textContent = "running";
  try {
    const response = await fetch("/api/agent/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ releaseName: $("#release-name").value }),
    });
    const data = await response.json();
    render(data);
    $("#status").textContent = "complete";
  } catch (error) {
    $("#status").textContent = "failed";
    $("#summary").textContent = error.message;
  } finally {
    $("#run").disabled = false;
  }
}

$("#run").addEventListener("click", run);
