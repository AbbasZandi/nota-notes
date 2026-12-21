import { formatJalaliDate } from '@core/jalali/jalali';
import { createId, type NoteContainer } from '@core/models/types';

export interface PageTemplate {
  id: string;
  name: string;
  description: string;
  defaultTitle: string;
  tags: string[];
  createContainers: () => NoteContainer[];
}

const p = (text = '') => ({
  type: 'paragraph',
  ...(text ? { content: [{ type: 'text', text }] } : {}),
});

const h = (level: 1 | 2 | 3, text: string) => ({
  type: 'heading',
  attrs: { level },
  content: [{ type: 'text', text }],
});

const task = (text: string, checked = false) => ({
  type: 'taskItem',
  attrs: { checked },
  content: [p(text)],
});

const bullet = (text: string) => ({
  type: 'listItem',
  content: [p(text)],
});

const tableRow = (cells: string[], isHeader = false) => ({
  type: 'tableRow',
  content: cells.map((text) => ({
    type: isHeader ? 'tableHeader' : 'tableCell',
    content: [p(text)],
  })),
});

function makeContainer(content: Record<string, unknown>[], width = 560, height = 300): NoteContainer[] {
  return [
    {
      id: createId(),
      x: 24,
      y: 20,
      width,
      height,
      zIndex: 1,
      dir: 'rtl',
      content: { type: 'doc', content },
    },
  ];
}

export const PAGE_TEMPLATES: PageTemplate[] = [
  {
    id: 'blank',
    name: 'صفحه خالی',
    description: 'بوم آزاد خالی برای شروع سریع یادداشت جدید',
    defaultTitle: 'صفحه بدون عنوان',
    tags: [],
    createContainers: () => makeContainer([p()], 360, 28),
  },
  {
    id: 'todo',
    name: 'لیست کارهای روزانه',
    description: 'اولویت‌های مهم، چک‌لیست تعاملی و یادآوری‌های امروز',
    get defaultTitle() {
      return `کارهای ${formatJalaliDate(new Date())}`;
    },
    tags: ['کار', 'مهم'],
    createContainers: () =>
      makeContainer([
        h(2, '⭐ اولویت‌های اصلی (حداکثر ۳ کار)'),
        { type: 'taskList', content: [task('اولویت اول'), task('اولویت دوم'), task('اولویت سوم')] },
        h(3, '📋 سایر کارها و پیگیری‌ها'),
        { type: 'taskList', content: [task('پاسخ به پیام‌ها / ایمیل‌ها'), task('بررسی تقویم فردا')] },
        h(3, '📝 یادداشت‌های کوتاه امروز'),
        p(),
      ]),
  },
  {
    id: 'meeting',
    name: 'صورت‌جلسه کامل',
    description: 'تاریخ، حاضران، دستور جلسه، مصوبات و جدول پیگیری اقدامات',
    get defaultTitle() {
      return `صورت‌جلسه ${formatJalaliDate(new Date())}`;
    },
    tags: ['کار', 'پیگیری'],
    createContainers: () =>
      makeContainer([
        h(2, `صورت‌جلسه مورخ ${formatJalaliDate(new Date())}`),
        p('📍 محل / لینک جلسه: '),
        p('👥 حاضران: '),
        p('🎯 هدف جلسه: '),
        h(3, 'دستور جلسه'),
        { type: 'bulletList', content: [bullet('بررسی گزارش وضعیت'), bullet('تصمیم‌گیری موضوع اصلی')] },
        h(3, 'مصوبات و اقدامات بعدی'),
        {
          type: 'table',
          content: [
            tableRow(['اقدام', 'مسئول', 'مهلت', 'وضعیت'], true),
            tableRow(['', '', '', 'در انتظار']),
            tableRow(['', '', '', 'در انتظار']),
          ],
        },
        p(),
      ]),
  },
  {
    id: 'weekly',
    name: 'برنامه‌ریزی هفتگی',
    description: 'برنامه کامل شنبه تا جمعه با هدف‌های کلیدی هفته',
    get defaultTitle() {
      return `برنامه هفته — ${formatJalaliDate(new Date())}`;
    },
    tags: ['شخصی', 'کار'],
    createContainers: () =>
      makeContainer([
        h(2, '🎯 اهداف کلیدی این هفته'),
        { type: 'taskList', content: [task('هدف اول'), task('هدف دوم'), task('هدف سوم')] },
        h(3, '📅 برنامه روزهای هفته'),
        {
          type: 'table',
          content: [
            tableRow(['روز', 'کارهای اصلی'], true),
            ...['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'].map((d) =>
              tableRow([d, '']),
            ),
          ],
        },
        h(3, '🔄 مرور پایان هفته'),
        p('چه چیزهایی عالی پیش رفت؟ '),
        p('چه چیزهایی برای هفته بعد بهبود یابد؟ '),
      ]),
  },
  {
    id: 'cornell',
    name: 'یادداشت‌برداری کرنل (Cornell)',
    description: 'روش علمی مطالعه با کلیدواژه‌ها، نکات اصلی و جمع‌بندی نهایی',
    defaultTitle: 'یادداشت کرنل',
    tags: ['مطالعه'],
    createContainers: () =>
      makeContainer([
        h(2, 'عنوان درس / موضوع'),
        p(`تاریخ: ${formatJalaliDate(new Date())}  •  منبع: `),
        {
          type: 'table',
          content: [
            tableRow(['کلیدواژه‌ها / سؤالات', 'یادداشت‌های اصلی و توضیحات'], true),
            tableRow(['مفهوم ۱:', '']),
            tableRow(['مفهوم ۲:', '']),
            tableRow(['سؤال کلیدی:', '']),
          ],
        },
        h(3, 'جمع‌بندی (خلاصه در ۳ خط)'),
        { type: 'blockquote', content: [p('مهم‌ترین نتیجه‌گیری از این مبحث...')] },
      ]),
  },
  {
    id: 'book-summary',
    name: 'خلاصه کتاب',
    description: 'ثبت مشخصات کتاب، نقل‌قول‌های برگزیده و ایده‌های کاربردی',
    defaultTitle: 'خلاصه کتاب جدید',
    tags: ['مطالعه', 'ایده'],
    createContainers: () =>
      makeContainer([
        h(2, '📚 نام کتاب'),
        p('نویسنده:  •  امتیاز من: ⭐⭐⭐⭐⭐'),
        h(3, 'چرا این کتاب را خواندم؟'),
        p(),
        h(3, 'نکات و ایده‌های کلیدی'),
        { type: 'orderedList', content: [bullet('ایده اول: '), bullet('ایده دوم: '), bullet('ایده سوم: ')] },
        h(3, 'نقل‌قول‌های برگزیده'),
        { type: 'blockquote', content: [p('«متن نقل‌قول...»')] },
        h(3, 'چطور در زندگی/کار اجرا کنم؟'),
        { type: 'taskList', content: [task('اقدام عملی اول')] },
      ]),
  },
  {
    id: 'budget',
    name: 'مالی و بودجه ماهانه',
    description: 'ثبت درآمدها، هزینه‌های ثابت و متغیر و مانده ماهانه',
    get defaultTitle() {
      return `بودجه ${formatJalaliDate(new Date())}`;
    },
    tags: ['شخصی', 'مهم'],
    createContainers: () =>
      makeContainer([
        h(2, '💰 مدیریت مالی و بودجه ماهانه'),
        {
          type: 'table',
          content: [
            tableRow(['شرح', 'دسته', 'مبلغ (تومان)', 'نوع'], true),
            tableRow(['حقوق / درآمد', 'درآمد', '', 'درآمد']),
            tableRow(['اجاره / قبوض', 'ثابت', '', 'هزینه']),
            tableRow(['خوراک و خرید', 'متغیر', '', 'هزینه']),
            tableRow(['پس‌انداز', 'سرمایه‌گذاری', '', 'پس‌انداز']),
          ],
        },
        h(3, 'جمع‌بندی ماه'),
        p('مجموع درآمد:  •  مجموع هزینه:  •  مانده: '),
      ]),
  },
  {
    id: 'habit-tracker',
    name: 'ردیاب عادت‌های هفتگی',
    description: 'پیگیری روزانه عادت‌های مثبت در طول هفته با جدول آماده',
    defaultTitle: 'ردیاب عادت‌های هفته',
    tags: ['شخصی'],
    createContainers: () =>
      makeContainer([
        h(2, '✅ ردیاب عادت‌های هفتگی'),
        {
          type: 'table',
          content: [
            tableRow(['عادت', 'ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'], true),
            tableRow(['ورزش', '', '', '', '', '', '', '']),
            tableRow(['مطالعه', '', '', '', '', '', '', '']),
            tableRow(['خواب به‌موقع', '', '', '', '', '', '', '']),
            tableRow(['آب کافی', '', '', '', '', '', '', '']),
          ],
        },
        p('از نماد ✓ برای انجام‌شده و ✗ برای انجام‌نشده استفاده کنید.'),
      ]),
  },
  {
    id: 'project',
    name: 'طرح و مدیریت پروژه',
    description: 'هدف، ذی‌نفعان، مراحل اجرا، ریسک‌ها و منابع پروژه',
    defaultTitle: 'طرح پروژه جدید',
    tags: ['ایده', 'کار'],
    createContainers: () =>
      makeContainer([
        h(2, '🚀 نام پروژه'),
        p('هدف اصلی:  •  تاریخ تحویل: '),
        h(3, 'مراحل اجرا (Roadmap)'),
        {
          type: 'taskList',
          content: [task('فاز ۱: بررسی و طراحی'), task('فاز ۲: پیاده‌سازی'), task('فاز ۳: تست و تحویل')],
        },
        h(3, 'ریسک‌ها و نکات مهم'),
        { type: 'bulletList', content: [bullet('ریسک احتمالی و راه‌حل')] },
        h(3, 'منابع و لینک‌ها'),
        p(),
      ]),
  },
  {
    id: 'brainstorm',
    name: 'طوفان فکری و ایده',
    description: 'فضای آزاد برای ثبت مسئله، ایده‌ها، مزایا/معایب و انتخاب بهترین گزینه',
    defaultTitle: 'ایده‌پردازی جدید',
    tags: ['ایده'],
    createContainers: () =>
      makeContainer([
        h(2, '💡 مسئله / سؤال اصلی'),
        p(),
        h(3, 'ایده‌های خام'),
        { type: 'bulletList', content: [bullet('ایده ۱: '), bullet('ایده ۲: '), bullet('ایده ۳: ')] },
        h(3, 'مقایسه سریع'),
        {
          type: 'table',
          content: [
            tableRow(['ایده', 'مزایا', 'معایب / چالش'], true),
            tableRow(['ایده ۱', '', '']),
            tableRow(['ایده ۲', '', '']),
          ],
        },
        p(),
      ]),
  },
  {
    id: 'travel',
    name: 'چک‌لیست سفر',
    description: 'مدارک، وسایل ضروری، رزروها و برنامه سفر',
    defaultTitle: 'برنامه سفر',
    tags: ['شخصی'],
    createContainers: () =>
      makeContainer([
        h(2, '🧳 چک‌لیست و برنامه سفر'),
        p('مقصد:  •  تاریخ رفت/برگشت: '),
        h(3, 'مدارک و رزروها'),
        { type: 'taskList', content: [task('کارت ملی / پاسپورت'), task('بلیط و واچر اقامت')] },
        h(3, 'وسایل ضروری'),
        { type: 'taskList', content: [task('شارژر و پاوربانک'), task('داروها و لوازم بهداشتی'), task('لباس مناسب فصل')] },
        h(3, 'جاذبه‌ها و مکان‌های دیدنی'),
        { type: 'bulletList', content: [bullet('مکان اول')] },
      ]),
  },
  {
    id: 'study',
    name: 'جزوه و خلاصه درس',
    description: 'قالب استاندارد برای کلاس، سمینار و مرور سریع امتحانات',
    defaultTitle: 'جزوه جدید',
    tags: ['مطالعه'],
    createContainers: () =>
      makeContainer([
        h(2, 'موضوع درس'),
        p(`تاریخ: ${formatJalaliDate(new Date())}  •  استاد / مدرس: `),
        { type: 'blockquote', content: [p('تعریف یا نکته کلیدی این جلسه...')] },
        h(3, 'نکات مهم و مثال‌ها'),
        { type: 'bulletList', content: [bullet('نکته اول')] },
        h(3, 'تمرین‌ها و سؤالات'),
        { type: 'taskList', content: [task('حل تمرین فصل')] },
      ]),
  },
];
