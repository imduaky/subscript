export default function (content, { lib, platform }) {
  // platform === "mihomo"
  const cfg = lib.yaml.safeLoad(content);
  const mihomo = lib.createMihomo();

  const nodes = mihomo.parse([...cfg.proxies]);
  return nodes.map((n) => {
    if (n.name.includes("Disable")) {
      // label only accept string value
      n.nodeMeta.label.Enabled = "false";
    }
    if (n.name.includes("香港")) {
      n.nodeMeta.label.Location = "HKG";
    }
    return n;
  });
}
