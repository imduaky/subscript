export default function (content, { lib, platform }) {
  // platform === "mihomo"
  const cfg = lib.yaml.load(content);
  const mihomo = lib.createMihomo();

  const nodes = mihomo.parse([...cfg.proxies]);
  return nodes.map((n) => {
    if (n.name.includes("Disable")) {
      // label only accept string value
      n.labels.Enabled = "false";
    }
    if (n.name.includes("香港")) {
      n.labels.Location = "HKG";
    }
    return n;
  });
}
