const configure = (
  {
    /*省略参数*/
  },
) => ({
  enable_format: {
    type: "boolean",
    defaultValue: true,
    name: "格式化输出",
  },
  enable_tailscale: {
    type: "boolean",
    defaultValue: false,
    name: "添加 Tailscale Outbound",
    description:
      "添加一个 [Tailscale Endpoint](https://sing-box.sagernet.org/en/docs/configuration/endpoint/tailscale) 到配置文件中并提供基础配置",
  },
  enable_override: {
    // type: "boolean",
    // 如果指定了default且可以探测到类型就可以不写type
    defaultValue: false,
    name: "覆写",
    description: "在构建节点时触发覆写",
    // 在外部请求带有 HTTP之类的参数也可以触发这个，
    // query 代表从 HTTP-GET Query里面查询，header代表从头部里面查询，HTTP覆盖的大于用户在 GUI 点击的权重。
    requestControl: {
      enabled: true,
      query: "override",
    },
  },
  patch_type: {
    defaultValue: "",
    name: "修补",
    description: "在构建节点时触发修补",
    requestControl: {
      enabled: true,
      header: "X-Sing-Patch",
    },
  },
});

const produce = ({
  lib,
  config,
  request,
  response,
  /*省略参数*/
}) => {
  const fetcher = lib.createGithubFetcher();
  const cache = lib.createCache();
  cache
    .get("sing-box-config", () =>
      fetcher
        .get()
        .user("github_user")
        .repo("github_repo")
        // 可用hash也可以用 branch 还有 tag
        // .hash("xxxxxx")
        // .tag("xxxxx")
        .branch("master")
        .file("config/sing-box.json")
        .ret(),
    )
    .get("sing-box-patch", () => {
      if (config.patch_type) return null;
      return fetcher
        .get()
        .user("github_user")
        .repo("github_repo")
        .branch("master")
        .file(`config/sing-box-patch-${config.patch_type}.js`)
        .ret();
    })
    .catch((e) => {
      response.writeCode(400);
      response.write("get resources failed");
    })
    .then((content) => {
      const configFile = content["sing-box-config"];
      const singConfig = JSON.parse(configFile);
      const patchFile = content["sing-box-patch"];
      if (patchFile) lib.evalScript(patchFile, [singConfig]);
      if (config.enable_tailscale) {
        let tsId = lib.secret.get("tailscale-id");
        if (!tsId) tsId = lib.user.id();
        singConfig.endpoints = [
          ...(singConfig.endpoints ?? []),
          {
            type: "tailscale",
            tag: `tailscale_${tsId}`, // 这里获取到的是我们管理员配置的用户id
          },
        ];
      }
      singConfig.outbounds = [
        ...(singConfig.outbounds ?? []),
        ...lib
          .createSingBox("1.14.1")
          .produce(lib.user.proxies(), config.enable_override),
      ];
      if (config.enable_format)
        response.write(JSON.stringify(singConfig, null, 2));
      else response.write(singConfig);
    });
  return null;
};
