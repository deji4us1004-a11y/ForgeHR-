declare module 'plotly.js-dist-min' {
  import type * as PlotlyTypes from 'plotly.js';
  const Plotly: {
    react: (
      root: HTMLElement | string,
      data: PlotlyTypes.Data[],
      layout?: Partial<PlotlyTypes.Layout>,
      config?: Partial<PlotlyTypes.Config>
    ) => Promise<PlotlyTypes.PlotlyHTMLElement>;
    purge: (root: HTMLElement | string) => void;
    Plots: {
      resize: (root: HTMLElement | string) => void;
    };
  };
  export default Plotly;
}
