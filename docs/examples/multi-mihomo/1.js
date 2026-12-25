const configure = (
  {
    /*省略参数*/
  },
) => ({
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
});

const produce = ({
  lib,
  config,
  request,
  response,
  /*省略参数*/
}) => {
  const mihomo = lib.creatMihomo(); // 默认为 SubScript支持的最新版本。
  return {
    proxies: mihomo.produce(lib.user.proxies(), config.enable_override),
  };
};
