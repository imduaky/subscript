export default function (content, { lib, platform }) {
  // platform === "sing-box"
  const cfg = JSON.parse(content);
  const singbox =
    lib.createSingBox(/* 这里没有指定版本，我们默认就用最新版本，当然如果是请求脚本触发的或者debug环境触发的我们就用传进来解析的UA版本来处理 ，根据不同版本返回不同的实现 我们要兼任多个版本*/);

  const nodes = singbox.parse([...cfg.outbounds]);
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
