// Verification of Attention Required Collapsible List logic

function computeAttentionDisplay(attentionList, isAttentionExpanded) {
  const totalCount = attentionList.length;
  const badgeText = `${totalCount} Patients`;
  const visibleList = isAttentionExpanded ? attentionList : attentionList.slice(0, 5);
  const showControl = totalCount > 5;
  const buttonLabel = showControl 
    ? (isAttentionExpanded ? 'Show less' : `View all ${totalCount} patients`)
    : null;
  const buttonIcon = showControl
    ? (isAttentionExpanded ? 'ChevronUp' : 'ChevronDown')
    : null;

  return {
    totalCount,
    badgeText,
    visibleCount: visibleList.length,
    visibleList,
    showControl,
    buttonLabel,
    buttonIcon
  };
}

console.log("=== RUNNING ATTENTION REQUIRED COMPONENT LOGIC TESTS ===");

// Scenario 1: 19 patients (Default state - Collapsed)
const mock19 = Array.from({ length: 19 }, (_, i) => ({ patient_id: `P-${i + 1}`, name: `Patient ${i + 1}` }));
const state19_collapsed = computeAttentionDisplay(mock19, false);
console.log("\nScenario 1: 19 patients (Collapsed - Default):");
console.log(`  - Badge text: "${state19_collapsed.badgeText}" (Expected: "19 Patients")`);
console.log(`  - Visible count: ${state19_collapsed.visibleCount} (Expected: 5)`);
console.log(`  - Show control: ${state19_collapsed.showControl} (Expected: true)`);
console.log(`  - Button label: "${state19_collapsed.buttonLabel}" (Expected: "View all 19 patients")`);
console.log(`  - Button icon: ${state19_collapsed.buttonIcon} (Expected: ChevronDown)`);
if (state19_collapsed.badgeText !== "19 Patients" || state19_collapsed.visibleCount !== 5 || !state19_collapsed.showControl || state19_collapsed.buttonLabel !== "View all 19 patients" || state19_collapsed.buttonIcon !== "ChevronDown") {
  throw new Error("Scenario 1 failed!");
}

// Scenario 2: 19 patients (Expanded)
const state19_expanded = computeAttentionDisplay(mock19, true);
console.log("\nScenario 2: 19 patients (Expanded):");
console.log(`  - Badge text: "${state19_expanded.badgeText}" (Expected: "19 Patients")`);
console.log(`  - Visible count: ${state19_expanded.visibleCount} (Expected: 19)`);
console.log(`  - Show control: ${state19_expanded.showControl} (Expected: true)`);
console.log(`  - Button label: "${state19_expanded.buttonLabel}" (Expected: "Show less")`);
console.log(`  - Button icon: ${state19_expanded.buttonIcon} (Expected: ChevronUp)`);
if (state19_expanded.badgeText !== "19 Patients" || state19_expanded.visibleCount !== 19 || !state19_expanded.showControl || state19_expanded.buttonLabel !== "Show less" || state19_expanded.buttonIcon !== "ChevronUp") {
  throw new Error("Scenario 2 failed!");
}

// Scenario 3: Toggle back to Collapsed
const state19_recollapsed = computeAttentionDisplay(mock19, false);
console.log("\nScenario 3: 19 patients (Re-collapsed):");
console.log(`  - Visible count: ${state19_recollapsed.visibleCount} (Expected: 5)`);
console.log(`  - Button label: "${state19_recollapsed.buttonLabel}" (Expected: "View all 19 patients")`);
if (state19_recollapsed.visibleCount !== 5 || state19_recollapsed.buttonLabel !== "View all 19 patients") {
  throw new Error("Scenario 3 failed!");
}

// Scenario 4: Exactly 5 patients
const mock5 = Array.from({ length: 5 }, (_, i) => ({ patient_id: `P-${i + 1}`, name: `Patient ${i + 1}` }));
const state5 = computeAttentionDisplay(mock5, false);
console.log("\nScenario 4: Exactly 5 patients:");
console.log(`  - Badge text: "${state5.badgeText}" (Expected: "5 Patients")`);
console.log(`  - Visible count: ${state5.visibleCount} (Expected: 5)`);
console.log(`  - Show control: ${state5.showControl} (Expected: false)`);
if (state5.visibleCount !== 5 || state5.showControl !== false || state5.buttonLabel !== null) {
  throw new Error("Scenario 4 failed!");
}

// Scenario 5: Fewer than 5 patients (3 patients)
const mock3 = Array.from({ length: 3 }, (_, i) => ({ patient_id: `P-${i + 1}`, name: `Patient ${i + 1}` }));
const state3 = computeAttentionDisplay(mock3, false);
console.log("\nScenario 5: 3 patients:");
console.log(`  - Badge text: "${state3.badgeText}" (Expected: "3 Patients")`);
console.log(`  - Visible count: ${state3.visibleCount} (Expected: 3)`);
console.log(`  - Show control: ${state3.showControl} (Expected: false)`);
if (state3.visibleCount !== 3 || state3.showControl !== false || state3.buttonLabel !== null) {
  throw new Error("Scenario 5 failed!");
}

// Scenario 6: 0 patients (Empty state)
const mock0 = [];
const state0 = computeAttentionDisplay(mock0, false);
console.log("\nScenario 6: 0 patients:");
console.log(`  - Badge text: "${state0.badgeText}" (Expected: "0 Patients")`);
console.log(`  - Visible count: ${state0.visibleCount} (Expected: 0)`);
console.log(`  - Show control: ${state0.showControl} (Expected: false)`);
if (state0.visibleCount !== 0 || state0.showControl !== false) {
  throw new Error("Scenario 6 failed!");
}

console.log("\n>>> ALL ATTENTION REQUIRED COMPONENT LOGIC TESTS PASSED <<<");
