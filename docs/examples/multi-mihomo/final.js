const configure = (
  {
    /*省略参数*/
  },
) => ({
  enable_format: {
    type: "boolean",
    defaultValue: true,
    name: "格式化输出",
    requestControl: {
      enabled: true,
      query: "format",
    },
  },
});

const produce = ({
  lib,
  config,
  request,
  response,
  prev,
  /*省略参数*/
}) => {
  if (prev.test !== "pass") {
    response.code(500);
    response.write("test failed");
    return null;
  }
  if (config.enable_format)
    response.write(lib.yaml.dump(prev.proxies, { indent: 2 }));
  else response.write(lib.yaml.dump(prev.proxies));
};
