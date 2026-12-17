import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from 'recharts';

/** Kept in its own file so the charting library loads only when this card is shown. */
export default function CollectionPie({
  totalCollected,
  remainingDue,
  isDark,
}: {
  totalCollected: number;
  remainingDue: number;
  isDark: boolean;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <PieChart>
        <Pie
          data={[
            { name: 'محصل', value: Math.max(1, totalCollected) },
            { name: 'متأخرات', value: remainingDue },
          ]}
          innerRadius={48}
          outerRadius={68}
          dataKey="value"
        >
          <Cell fill="#10B981" />
          <Cell fill={isDark ? '#3D161E' : '#FEE2E2'} />
        </Pie>
        <Tooltip
          contentStyle={{
            backgroundColor: isDark ? '#131D27' : '#FFFFFF',
            borderColor: isDark ? '#243447' : '#E2E8F0',
            borderRadius: '12px',
            color: isDark ? '#F8FAFC' : '#0F172A',
            fontSize: '12px',
          }}
          labelStyle={{ color: isDark ? '#F8FAFC' : '#0F172A', fontWeight: 700 }}
          itemStyle={{ color: isDark ? '#E2E8F0' : '#334155' }}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}
