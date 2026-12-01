/**
 * The land of the Indian subcontinent as a dot grid, for the sign-in panel's route map.
 *
 * Generated once with dotted-map 2.2.3 (the library behind the 21st.dev "World Map"
 * component), over the box 6.5–36.5°N, 67.5–97.5°E, height 64, diagonal grid, and stored
 * here so the sign-in page does not ship a world's worth of country outlines.
 *
 * Deliberately land only, with no country borders: a drawing of where parcels travel, not a
 * political map. The top rows (the Himalaya and beyond) are faded out by the panel.
 *
 * Each row is [y, startX, endX, startX, endX, …]: runs of dots one unit apart.
 */
export const MAP_WIDTH = 58.5;
export const MAP_HEIGHT = 63.22;

export const landRows: readonly (readonly number[])[] = [
  [0,0.5,58.5],
  [0.87,0,58],
  [1.73,0.5,58.5],
  [2.6,0,58],
  [3.46,0.5,58.5],
  [4.33,0,58],
  [5.2,0.5,58.5],
  [6.06,0,58],
  [6.93,0.5,58.5],
  [7.79,0,58],
  [8.66,0.5,58.5],
  [9.53,0,58],
  [10.39,0.5,58.5],
  [11.26,0,58],
  [12.12,0.5,58.5],
  [12.99,0,58],
  [13.86,0.5,58.5],
  [14.72,0,58],
  [15.59,0.5,58.5],
  [16.45,0,58],
  [17.32,0.5,58.5],
  [18.19,0,58],
  [19.05,0.5,58.5],
  [19.92,0,58],
  [20.79,0.5,58.5],
  [21.65,0,58],
  [22.52,0.5,58.5],
  [23.38,0,58],
  [24.25,0.5,58.5],
  [25.11,0,58],
  [25.98,0.5,58.5],
  [26.85,0,58],
  [27.71,0.5,58.5],
  [28.58,1,58],
  [29.45,2.5,58.5],
  [30.31,3,58],
  [31.18,4.5,44.5,47.5,58.5],
  [32.04,4,45,48,58],
  [32.91,4.5,41.5,48.5,58.5],
  [33.77,5,38,49,58],
  [34.64,5.5,8.5,10.5,37.5,49.5,58.5],
  [35.51,11,38,49,58],
  [36.37,10.5,36.5,50.5,58.5],
  [37.24,11,35,51,58],
  [38.1,10.5,33.5,51.5,58.5],
  [38.97,11,33,52,58],
  [39.84,11.5,32.5,52.5,58.5],
  [40.7,11,31,53,58],
  [41.57,11.5,30.5,53.5,58.5],
  [42.44,12,29,54,58],
  [43.3,12.5,28.5,53.5,58.5],
  [44.17,12,28,53,57],
  [45.03,12.5,25.5,53.5,55.5],
  [45.9,13,24],
  [46.77,13.5,24.5],
  [47.63,14,24],
  [48.5,14.5,24.5],
  [49.36,15,25],
  [50.23,14.5,24.5],
  [51.09,15,25],
  [51.96,15.5,24.5],
  [52.83,16,24],
  [53.69,16.5,23.5],
  [54.56,17,24],
  [55.43,17.5,23.5],
  [56.29,17,24],
  [57.16,17.5,22.5],
  [58.02,18,22,25,25],
  [58.89,18.5,21.5,24.5,25.5],
  [59.76,19,20,25,27],
  [60.62,19.5,19.5,24.5,26.5],
  [61.49,25,27],
  [62.35,24.5,27.5],
  [63.22,25,27],
];

/** City positions on the same grid, each snapped to its nearest dot. */
export const cities = {
  Delhi: [19, 18.19],
  Mumbai: [11, 38.97],
  Bengaluru: [20, 51.1],
  Kolkata: [41.5, 31.18],
  Chennai: [25, 51.1],
  Hyderabad: [22, 42.44],
  Ahmedabad: [10, 30.31],
  Jaipur: [16, 21.65],
  Lucknow: [26.5, 22.52],
  Pune: [12.5, 39.84],
  Guwahati: [48, 23.38],
  Kochi: [17.5, 57.16],
  Nagpur: [22.5, 34.64],
  Surat: [10.5, 34.64],
  Indore: [16.5, 31.18],
  Patna: [35, 25.11],
  Bhubaneswar: [36.5, 36.37],
  Coimbatore: [18.5, 55.43],
  Vizag: [30.5, 41.57],
  Chandigarh: [18.5, 13.86],
} as const satisfies Record<string, readonly [number, number]>;

export type City = keyof typeof cities;
