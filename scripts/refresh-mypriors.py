"""Update Atlas's subscriptions.json from two MyPriors downloads. Used by the morning sync.

python3 -I refresh-mypriors.py <checkout>/src/data core.json benchmark.json
  core.json:      https://mypriors.com/api/snapshot?view=core
  benchmark.json: https://mypriors.com/api/snapshot?view=benchmark

It only updates models already in subscriptions.json. New reset events are printed, not added,
because someone has to check whether the provider confirmed them. A failed assert means upstream changed shape.
"""
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

data, core_path, benchmark_path = map(Path, sys.argv[1:])
path = data / "subscriptions.json"
snapshot = json.loads(path.read_text())
sources = [source.read_bytes() for source in (core_path, benchmark_path)]
core, benchmark = [json.loads(raw)["snapshot"] for raw in sources]
assert core["generatedAt"] == benchmark["generatedAt"], "The two views are from different snapshots. Download both again."
if core["generatedAt"] <= snapshot["sourceGeneratedAt"]:
    sys.exit("MyPriors has nothing newer than " + snapshot["sourceGeneratedAt"])

def prices(source):
    return {
        row["variantId"].split("@")[0]: row
        for row in source["observations"]
        if row["benchmarkId"] == "subscription-token-price"
    }

benchmark_prices = prices(benchmark)
assert {key: row["details"] for key, row in prices(core).items()} == {
    key: row["details"] for key, row in benchmark_prices.items()
}

original = json.loads(path.read_text())
for model in snapshot["models"]:
    row = benchmark_prices[model["sourceModel"]]
    details = row["details"]
    model["dataDate"] = details["dataDate"]
    list_price = details.get("listPrice", {})
    model["apiPrices"].update({key: list_price[key] for key in model["apiPrices"] if key in list_price})
    if "mix" in model:
        model["mix"] = {key: details["mix"].get(key, 0) for key in model["mix"]}

    if "sameAs" in details:
        assert details["sameAs"] == "gemini-4-carbon"
        model["sameAs"] = "Gemini 4 Carbon"
        model["defaultPlan"] = details["plan"].split(" (")[0]
        model["plans"] = [{
            "id": model["defaultPlan"], "feeUsd": details["feeUsd"],
            "confidence": details["confidence"], "periodDays": 28,
            "usdPerMtok": row["value"],
        }]
        continue

    supported = {plan["id"]: plan for plan in model["plans"]}
    if model["family"] in {"gemini-4-carbon", "gemini-4-hydrogen", "claude-fable-5-2"}:
        model.pop("sameAs", None)
        prefix = "Google AI " if model["provider"] == "google" else "Claude "
        for plan in details["plans"]:
            if plan["plan"].startswith(prefix):
                supported.setdefault(plan["plan"], {"id": plan["plan"], "periodDays": 28})

    upstream = {plan["plan"].removesuffix(", legacy"): plan for plan in details["plans"]}
    for name, plan in supported.items():
        updated = upstream[name]
        plan["feeUsd"] = updated["feeUsd"]
        plan["confidence"] = "preliminary" if "preliminary" in updated else updated["confidence"]
        if model["family"] == "claude-fable-5-2":
            # MyPriors prices the shared limit at twice the measured Fable-only allowance.
            assert "12.3 times the fee" in row["note"] and updated["halfCap"]
            plan.update(apiRatio=1 / (12.3 * 2), reading="Shared limit")
        else:
            plan["usdPerMtok"] = updated["usdPerMtok"]
    model["plans"] = list(supported.values())

for tracker in snapshot["resets"]:
    upstream = next(item for item in core["planResets"] if item["labId"] == tracker["provider"])
    assert tracker["source"] == upstream["url"]
    existing = {event["source"]: event for event in tracker["events"]}
    for event in upstream["events"]:
        prior = existing.get(event["url"])
        if prior:
            prior.update({key: event[key] for key in ("at", "kind", "scope")})
        elif not event["url"].endswith("observed-20261202T0444Z"):  # Placeholder for a reset Atlas already has.
            print("UNREVIEWED RESET, not added:", tracker["provider"], json.dumps(event))

snapshot.update(
    capturedAt=datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
    sourceGeneratedAt=core["generatedAt"],
    sourceHash=hashlib.sha256(sources[0]).hexdigest(),
    benchmarkSourceHash=hashlib.sha256(sources[1]).hexdigest(),
)
tracked = {model["sourceModel"] for model in snapshot["models"]}
print("Upstream models Atlas does not track:", ", ".join(sorted(set(benchmark_prices) - tracked)))
changed_models = [new["family"] for old, new in zip(original["models"], snapshot["models"]) if old != new]
print("Changed models:", len(changed_models), ", ".join(changed_models))
print("Total plans:", sum(len(model["plans"]) for model in snapshot["models"]))
models = json.loads((data / "benchmarks.json").read_text())["models"]
for model in snapshot["models"]:
    rates = {(row["inputPrice"], row["outputPrice"]) for row in models if row["family"] == model["family"]}
    expected = {tuple(model["apiPrices"][key] for key in ("input", "output"))}
    if rates != expected:
        print("Benchmark rates differ:", model["family"], rates, expected)
path.write_text(json.dumps(snapshot, indent=2, ensure_ascii=False) + "\n")
