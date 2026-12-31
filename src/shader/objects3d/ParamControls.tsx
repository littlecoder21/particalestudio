import { ColorField, Fold, RangeControl, ToggleRow, formatValue } from "../controls";
import { effectiveMax, type Parameter, type ParamValue, type ParamValues } from "./params";

interface ParamControlsProps {
  params: readonly Parameter[];
  /** resolved values: every parameter has one */
  values: ParamValues;
  onChange: (id: string, value: ParamValue) => void;
  /** group names that start open */
  open?: readonly string[];
  /** no folds: for short lists inside a card */
  flat?: boolean;
}

function readout(param: Parameter, value: number): string {
  if (param.format) return param.format(value);
  const text = formatValue(value, param.step!);
  return param.unit ? `${text}${param.unit}` : text;
}

function Control({ param, values, onChange }: { param: Parameter; values: ParamValues; onChange: ParamControlsProps["onChange"] }) {
  const value = values[param.id]!;
  if (param.type === "boolean") {
    return <ToggleRow title={param.label} description={param.hint ?? ""} enabled={value === true} onChange={(next) => onChange(param.id, next)} />;
  }
  if (param.type === "color") return <ColorField label={param.label} value={value as string} onChange={(next) => onChange(param.id, next)} />;
  if (param.type === "select") {
    return (
      <label className="object-select">
        <span className="control-label">{param.label}</span>
        <select value={value as string} onChange={(event) => onChange(param.id, event.target.value)}>
          {param.options!.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
    );
  }
  return (
    <RangeControl
      editable
      label={param.label}
      value={value as number}
      min={param.min!}
      max={effectiveMax(param, values)}
      step={param.step!}
      display={readout(param, value as number)}
      reset={param.default as number}
      onChange={(next) => onChange(param.id, next)}
    />
  );
}

/** Every editor in the builder is drawn from a parameter list, so a control only exists where there is a value behind it. */
export default function ParamControls({ params, values, onChange, open = [], flat }: ParamControlsProps) {
  const shown = params.filter((p) => !p.when || p.when(values));
  if (flat) {
    return (
      <>
        {shown.map((param) => (
          <Control key={param.id} param={param} values={values} onChange={onChange} />
        ))}
      </>
    );
  }
  const groups = [...new Set(shown.map((p) => p.group))];
  return (
    <>
      {groups.map((group) => {
        const list = shown.filter((p) => p.group === group);
        const changed = list.filter((p) => values[p.id] !== p.default).length;
        return (
          <Fold key={group} title={group} hint={changed ? `${changed} changed` : undefined} defaultOpen={open.includes(group)}>
            {list.map((param) => (
              <Control key={param.id} param={param} values={values} onChange={onChange} />
            ))}
          </Fold>
        );
      })}
    </>
  );
}
