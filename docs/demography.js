"use strict";

const Demography = (() => {
  const defaultGroups = ["00", "01", ...Array.from({ length: 18 }, (_, i) => String(5 * (i + 1)).padStart(2, "0"))];
  const ranges = { young: [0, 15], work: [15, 65], old: [65, Infinity] };
  const isAge = (metric) => Object.hasOwn(ranges, metric) || metric.startsWith("age:");
  function label(group, index, groups) {
    const start = Number(group);
    if (index === groups.length - 1) return start + "+";
    const last = Number(groups[index + 1]) - 1;
    return start === last ? String(start) : start + "–" + last;
  }
  function share(profile, groups, metric) {
    if (!profile || profile.m.length !== groups.length || profile.f.length !== groups.length) return null;
    const span = ranges[metric];
    let total = 0, numerator = 0;
    for (let i = 0; i < groups.length; i++) {
      const value = profile.m[i] + profile.f[i], age = Number(groups[i]);
      total += value;
      if (span ? age >= span[0] && age < span[1] : metric === "age:" + groups[i]) numerator += value;
    }
    return total > 0 ? numerator * 100 / total : null;
  }
  function options(groups, heading, prefix) {
    const group = document.createElement("optgroup");
    group.label = heading;
    groups.forEach((start, index) => group.append(new Option(
      prefix + " " + label(start, index, groups) + " (%)", "age:" + start,
    )));
    return group;
  }
  return { defaultGroups, isAge, label, options, share };
})();
