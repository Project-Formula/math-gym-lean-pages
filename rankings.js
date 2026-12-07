const theoremResults = {
  updated: "2026-11-28",
  tiers: {
    "Tier 1": {
      taskCount: 20,
      models: [
        {name: "Claude Opus 5.5", accepted: 18, scored: 20, source: "Task-level records"},
        {name: "Grok 4.7", accepted: 18, scored: 20, source: "Team summary"},
        {name: "Kimi K3.1 Pro", accepted: 14, scored: 19, reportedTotal: 20, source: "Team summary"},
        {name: "DeepSeek V4 Pro", accepted: 4, scored: 20, source: "Task-level records"}
      ]
    },
    "Tier 2": {
      taskCount: 20,
      models: [
        {name: "GPT-6 Sol", accepted: 15, scored: 20, source: "Team summary"},
        {name: "GPT-6 Astra", accepted: 15, scored: 20, source: "Team summary"},
        {name: "Claude Opus 5.5", accepted: 11, scored: 20, source: "Task-level records"},
        {name: "Kimi K3.1 Pro", accepted: 5, scored: 20, source: "Task-level records"},
        {
          name: "DeepSeek V4.1 Flash-1017", accepted: 3, scored: 20, source: "Task-level records",
          versionNote: "DeepSeek labeled Flash as V4.1-Flash-1017 at evaluation setup. Requests and responses both used the API alias deepseek-flash, which was not pinned to a dated snapshot."
        }
      ]
    }
  }
};

function theoremPassRate(model, taskCount) {
  if (!model) return null;
  const total = model.reportedTotal ?? (model.scored === taskCount ? taskCount : null);
  return total === null ? null : 100 * model.accepted / total;
}

function theoremScoresCSV(entries) {
  const rows = [["tier", "model", "accepted", "scored", "total", "pass_rate", "status", "source", "version_note"]];
  for (const [tier, {models, taskCount}] of entries) {
    for (const model of models) {
      const rate = theoremPassRate(model, taskCount);
      const status = model.reportedTotal ? "team_reported" : model.scored === taskCount ? "complete" : model.scored === null ? "testing" : "partial";
      rows.push([tier, model.name, model.accepted, model.scored, taskCount, rate === null ? "" : rate + "%", status, model.source, model.versionNote]);
    }
  }
  return "\uFEFF" + rows.map(row => row.map(value => '"' + String(value ?? "").replaceAll('"', '""') + '"').join(",")).join("\r\n");
}

class MathGymRankings extends HTMLElement {
  connectedCallback() {
    if (this.querySelector(".ranking-card")) return;
    this.innerHTML = `
      <div class="ranking-card">
        <div class="ranking-header">
          <h2>Model leaderboard</h2>
          <p class="ranking-date">Results as of <time datetime="${theoremResults.updated}"></time></p>
        </div>
        <div class="ranking-tabs" role="tablist" aria-label="Theorem Proving results"></div>
        <div class="ranking-dashboard">
          <dl class="ranking-stats"></dl>
          <div class="ranking-tools">
            <input type="search" placeholder="Search models" aria-label="Search models">
            <select aria-label="Sort models">
              <option value="rank">Highest pass rate</option>
              <option value="name">Model name (A–Z)</option>
            </select>
            <div class="ranking-toggle" role="group" aria-label="Leaderboard view">
              <button type="button" data-view="table" aria-pressed="true">Table</button>
              <button type="button" data-view="chart" aria-pressed="false">Chart</button>
            </div>
          </div>
          <div class="ranking-content"></div>
          <div class="ranking-footer">
            <p class="ranking-caption" aria-live="polite"></p>
            <details><summary>Scoring and provenance</summary><div class="ranking-notes"></div></details>
            <div class="ranking-footer-links">
              <a class="ranking-export" download="math-gym-leaderboard.csv">Download CSV</a>
              <a class="ranking-protocol">Scoring guide</a>
            </div>
          </div>
        </div>
      </div>`;
    const select = selector => this.querySelector(selector);
    select("time").textContent = new Intl.DateTimeFormat("en", {
      dateStyle: "medium",
      timeZone: "UTC"
    }).format(new Date(theoremResults.updated));
    const tabs = select(".ranking-tabs");
    const dashboard = select(".ranking-dashboard");
    const search = select("input");
    const sort = select("select");
    const toggle = select(".ranking-toggle");
    const exportLink = select(".ranking-export");
    const entries = Object.entries(theoremResults.tiers);
    const views = [...entries.map(([tier]) => tier), "Compare tiers"];
    const prefix = this.id || "theorem-rankings";
    const buttons = [];
    const panels = [];
    let active = 0;
    let view = "table";
    let exportURL;

    const node = (tag, text = "", className = "") => {
      const el = document.createElement(tag);
      el.textContent = text;
      if (className) el.className = className;
      return el;
    };
    const asRate = rate => rate === null ? "—" : rate + "%";
    const score = rate => {
      const result = node("span", "", "ranking-rate");
      if (rate !== null) {
        const meter = node("meter", "", "ranking-meter");
        meter.max = 100;
        meter.value = rate;
        meter.setAttribute("aria-hidden", "true");
        result.append(meter);
      }
      result.append(node("span", asRate(rate)));
      return result;
    };
    const ranked = entries.map(([, {models, taskCount}]) => {
      const results = models.map(model => ({...model, rate: theoremPassRate(model, taskCount)}));
      results.sort((a, b) => (b.rate ?? -1) - (a.rate ?? -1));
      return results.map(model => ({
        ...model,
        rank: model.rate === null ? null : results.findIndex(other => other.rate === model.rate) + 1,
        progress: model.rate !== null ? `${model.accepted} / ${model.reportedTotal ?? taskCount}`
          : model.scored === null ? "Testing" : `${model.scored} / ${taskCount} scored`
      }));
    });
    const names = [...new Set(ranked.flat().map(model => model.name))].sort();
    const comparison = names.map(name => ({
      name,
      rates: ranked.map(models => models.find(model => model.name === name)?.rate ?? null)
    }));

    function rowsForView() {
      const models = ranked[active] ?? comparison;
      const query = search.value.trim().toLowerCase();
      const rows = models.filter(model => model.name.toLowerCase().includes(query));
      if (sort.value === "name") rows.sort((a, b) => a.name.localeCompare(b.name));
      return rows;
    }

    function renderTable(rows, compare) {
      const wrap = node("div", "", "ranking-table-wrap");
      const table = node("table", "", "ranking-table");
      table.setAttribute("aria-label", `Theorem Proving ${views[active]} results`);
      const labels = compare
        ? [["Model", ""], ...entries.map(([tier]) => [tier, "ranking-numeric ranking-score"])]
        : [["Rank", "ranking-rank"], ["Model", ""], ["Passed", "ranking-numeric"], ["Pass rate", "ranking-numeric ranking-score"], ["Source", "ranking-source"]];
      const header = table.createTHead().insertRow();
      for (const [label, className] of labels) {
        const cell = node("th", label, className);
        cell.scope = "col";
        header.append(cell);
      }
      const body = table.createTBody();
      for (const model of rows) {
        const row = body.insertRow();
        const modelCell = node("th", model.name);
        modelCell.scope = "row";
        if (compare) {
          row.append(modelCell);
          for (const rate of model.rates) {
            const cell = node("td", "", "ranking-numeric");
            cell.append(score(rate));
            row.append(cell);
          }
        } else {
          if (model.rank === 1) row.className = "ranking-leader";
          const rank = node("td", "", "ranking-numeric");
          rank.append(node("span", model.rank ?? "—", "ranking-place"));
          const rate = node("td", "", "ranking-numeric");
          rate.append(score(model.rate));
          row.append(rank, modelCell, node("td", model.progress, "ranking-numeric"), rate, node("td", model.source, "ranking-source ranking-muted"));
        }
      }
      wrap.append(table);
      return wrap;
    }

    function renderResults() {
      const rows = rowsForView();
      const chart = view === "chart" && active < entries.length;
      let content;
      if (!rows.length) {
        content = node("p", "No models match your search.", "ranking-empty");
      } else if (chart) {
        content = node("ul", "", "ranking-chart");
        content.setAttribute("aria-label", views[active] + " pass-rate chart");
        for (const model of rows) {
          const item = node("li", "", "ranking-chart-item");
          item.append(node("strong", model.name), score(model.rate));
          content.append(item);
        }
      } else {
        content = renderTable(rows, active === entries.length);
      }
      select(".ranking-content").replaceChildren(content);
      const total = (ranked[active] ?? comparison).length;
      select(".ranking-caption").textContent = `Showing ${rows.length} of ${total} models`;
    }

    function activate(index) {
      active = index;
      const compare = index === entries.length;
      buttons.forEach((button, position) => {
        button.setAttribute("aria-selected", String(position === index));
        button.tabIndex = position === index ? 0 : -1;
        panels[position].hidden = position !== index;
      });
      panels[index].append(dashboard);
      toggle.hidden = compare;
      sort.hidden = compare;
      const activeEntries = compare ? entries : [entries[index]];
      const models = ranked[index] ?? comparison;
      const taskCount = activeEntries.reduce((sum, [, tier]) => sum + tier.taskCount, 0);
      const metrics = [
        compare ? ["Difficulty tiers", entries.length] : ["Best pass rate", asRate(models[0]?.rate ?? null)],
        ["Models", models.length],
        ["Tasks", taskCount]
      ];
      select(".ranking-stats").replaceChildren(...metrics.map(([label, value]) => {
        const stat = node("div");
        stat.append(node("dt", label), node("dd", value));
        return stat;
      }));
      const notes = [compare
        ? "Each column has its own task set. A dash indicates a missing or unpublished result for that tier."
        : "Pass rate is the number of accepted proofs divided by all " + taskCount + " tasks in the tier. Equal pass rates share a rank."];
      for (const [tier, {models, taskCount}] of activeEntries) {
        for (const model of models) {
          if (model.reportedTotal && model.scored !== taskCount) notes.push(`${model.name} (${tier}) is team-reported. At this snapshot, ${model.scored} of ${taskCount} tasks had been individually scored.`);
          if (model.versionNote) notes.push(model.versionNote);
        }
      }
      select(".ranking-notes").replaceChildren(...notes.map(note => node("p", note)));
      if (exportURL) URL.revokeObjectURL(exportURL);
      exportURL = URL.createObjectURL(new Blob([theoremScoresCSV(activeEntries)], {type: "text/csv;charset=utf-8"}));
      exportLink.href = exportURL;
      exportLink.download = compare ? "math-gym-leaderboard.csv" : `math-gym-tier-${index + 1}.csv`;
      renderResults();
    }

    views.forEach((label, index) => {
      const button = node("button", label);
      button.type = "button";
      button.id = `${prefix}-tab-${index}`;
      button.setAttribute("role", "tab");
      const panel = node("div");
      panel.id = `${prefix}-panel-${index}`;
      panel.setAttribute("role", "tabpanel");
      panel.setAttribute("aria-labelledby", button.id);
      panel.tabIndex = 0;
      button.setAttribute("aria-controls", panel.id);
      button.addEventListener("click", () => activate(index));
      tabs.append(button);
      dashboard.before(panel);
      buttons.push(button);
      panels.push(panel);
    });
    tabs.addEventListener("keydown", event => {
      const current = buttons.indexOf(document.activeElement);
      const targets = {ArrowLeft: (current + buttons.length - 1) % buttons.length, ArrowRight: (current + 1) % buttons.length, Home: 0, End: buttons.length - 1};
      const next = targets[event.key];
      if (!Number.isInteger(next)) return;
      event.preventDefault();
      activate(next);
      buttons[next].focus();
    });
    toggle.addEventListener("click", event => {
      const clicked = event.target.closest("[data-view]");
      if (!clicked) return;
      view = clicked.dataset.view;
      for (const button of toggle.children) button.setAttribute("aria-pressed", String(button === clicked));
      renderResults();
    });
    search.addEventListener("input", renderResults);
    sort.addEventListener("change", renderResults);
    const syncTier = () => {
      if (location.hash === "#tier-1") activate(0);
      if (location.hash === "#tier-2") activate(1);
    };
    select(".ranking-protocol").href = this.getAttribute("protocol-href");
    activate(0);
    syncTier();
    window.addEventListener("hashchange", syncTier);
  }
}

customElements.define("math-gym-rankings", MathGymRankings);
