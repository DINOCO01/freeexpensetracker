export interface ChallengeWeek {
  week: number;
  dateRange: string;
  scheduledAmount: number;
  runningTarget: number;
}

const RAW_WEEKS: Array<[number, string, number]> = [
  [1, 'Jan 4 – Jan 10, 2027', 75],
  [2, 'Jan 11 – Jan 17, 2027', 75],
  [3, 'Jan 18 – Jan 24, 2027', 75],
  [4, 'Jan 25 – Jan 31, 2027', 75],
  [5, 'Feb 1 – Feb 7, 2027', 100],
  [6, 'Feb 8 – Feb 14, 2027', 100],
  [7, 'Feb 15 – Feb 21, 2027', 100],
  [8, 'Feb 22 – Feb 28, 2027', 100],
  [9, 'Mar 1 – Mar 7, 2027', 125],
  [10, 'Mar 8 – Mar 14, 2027', 125],
  [11, 'Mar 15 – Mar 21, 2027', 125],
  [12, 'Mar 22 – Mar 28, 2027', 125],
  [13, 'Mar 29 – Apr 4, 2027', 150],
  [14, 'Apr 5 – Apr 11, 2027', 150],
  [15, 'Apr 12 – Apr 18, 2027', 150],
  [16, 'Apr 19 – Apr 25, 2027', 150],
  [17, 'Apr 26 – May 2, 2027', 175],
  [18, 'May 3 – May 9, 2027', 175],
  [19, 'May 10 – May 16, 2027', 175],
  [20, 'May 17 – May 23, 2027', 175],
  [21, 'May 24 – May 30, 2027', 200],
  [22, 'May 31 – Jun 6, 2027', 200],
  [23, 'Jun 7 – Jun 13, 2027', 200],
  [24, 'Jun 14 – Jun 20, 2027', 200],
  [25, 'Jun 21 – Jun 27, 2027', 225],
  [26, 'Jun 28 – Jul 4, 2027', 225],
  [27, 'Jul 5 – Jul 11, 2027', 225],
  [28, 'Jul 12 – Jul 18, 2027', 225],
  [29, 'Jul 19 – Jul 25, 2027', 250],
  [30, 'Jul 26 – Aug 1, 2027', 250],
  [31, 'Aug 2 – Aug 8, 2027', 250],
  [32, 'Aug 9 – Aug 15, 2027', 250],
  [33, 'Aug 16 – Aug 22, 2027', 275],
  [34, 'Aug 23 – Aug 29, 2027', 275],
  [35, 'Aug 30 – Sep 5, 2027', 275],
  [36, 'Sep 6 – Sep 12, 2027', 275],
  [37, 'Sep 13 – Sep 19, 2027', 300],
  [38, 'Sep 20 – Sep 26, 2027', 300],
  [39, 'Sep 27 – Oct 3, 2027', 300],
  [40, 'Oct 4 – Oct 10, 2027', 300],
  [41, 'Oct 11 – Oct 17, 2027', 325],
  [42, 'Oct 18 – Oct 24, 2027', 325],
  [43, 'Oct 25 – Oct 31, 2027', 325],
  [44, 'Nov 1 – Nov 7, 2027', 325],
  [45, 'Nov 8 – Nov 14, 2027', 250],
  [46, 'Nov 15 – Nov 21, 2027', 250],
  [47, 'Nov 22 – Nov 28, 2027', 250],
  [48, 'Nov 29 – Dec 5, 2027', 250],
  [49, 'Dec 6 – Dec 12, 2027', 50],
  [50, 'Dec 13 – Dec 19, 2027', 50],
  [51, 'Dec 20 – Dec 26, 2027', 50],
  [52, 'Dec 27, 2027 – Jan 2, 2028', 50]
];

let cumulative = 0;
export const TEN_THOUSAND_CHALLENGE_2027: ChallengeWeek[] = RAW_WEEKS.map(([week, dateRange, scheduledAmount]) => {
  cumulative += scheduledAmount;
  return {
    week,
    dateRange,
    scheduledAmount,
    runningTarget: cumulative
  };
});

export const TEN_THOUSAND_CHALLENGE_TARGET = 10000;
export const TEN_THOUSAND_CHALLENGE_PERIOD = 'January 4, 2027 – January 2, 2028';
