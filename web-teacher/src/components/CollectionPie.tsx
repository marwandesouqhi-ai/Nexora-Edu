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
            backgroundColor: isDark ? 'rgba(28, 25, 25, 0.92)' : 'rgba(255, 255, 255, 0.92)',
            borderColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(24, 24, 27, 0.08)',
            borderRadius: '14px',
            color: isDark ? '#F4F4F5' : '#18181B',
            fontSize: '12px',
          }}
          labelStyle={{ color: isDark ? '#F4F4F5' : '#18181B', fontWeight: 700 }}
          itemStyle={{ color: isDark ? '#A1A1AA' : '#5C5C62' }}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}
