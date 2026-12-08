// LOCAL NAME ON A NON-DEFAULT ALIAS — `export { var_builder as var }` publishes `var`, and
// `var_builder` must survive in metadata so the edge can be traced back to its declaration.
const var_builder = function build(value) {
  return { built: value };
};

const plain = 1;

export { var_builder as var };
export { plain };
