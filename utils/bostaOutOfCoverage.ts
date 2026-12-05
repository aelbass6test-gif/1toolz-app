import { BostaConfig, BostaOutOfCoverageArea } from '../types';

export interface BostaCoverageAreaItem extends BostaOutOfCoverageArea {
  source: 'default' | 'custom';
  isCovered: boolean;
}

export interface BostaCoverageMatchResult {
  item: BostaCoverageAreaItem;
  matchedIn: 'city' | 'address' | 'governorate_city';
  matchedTerm: string;
  score: number;
}

export const BOSTA_CATEGORY_ADMIN = 'مراكز وقرى ومناطق إدارية';
export const BOSTA_CATEGORY_DESERT_ROADS = 'طرق / ظهير صحراوي / سواحل وواحات';

const RAW_DEFAULT_BOSTA_ROWS: Array<[number, string, string, string, string, string]> = [
  [1, 'الإسكندرية', 'برج العرب', 'بهيج', 'برج العرب - بهيج', BOSTA_CATEGORY_ADMIN],
  [2, 'الإسكندرية', 'برج العرب', 'الغربانيات', 'برج العرب - الغربانيات', BOSTA_CATEGORY_ADMIN],
  [3, 'الإسكندرية', 'برج العرب', 'ابو صير', 'برج العرب - ابو صير', BOSTA_CATEGORY_ADMIN],
  [4, 'الإسكندرية', 'برج العرب', 'الساحل الشمالي (ك 21 حتى الحمام)', 'برج العرب - الساحل الشمالي (ك 21 حتى الحمام)', BOSTA_CATEGORY_DESERT_ROADS],
  [5, 'الإسكندرية', 'العامرية', 'النهضة (قرى البنجر)', 'العامرية - النهضة (قرى البنجر)', BOSTA_CATEGORY_ADMIN],
  [6, 'الإسكندرية', 'العامرية', 'طريق الكافوري الصحراوي', 'العامرية - طريق الكافوري الصحراوي', BOSTA_CATEGORY_DESERT_ROADS],
  [7, 'الإسماعيلية', 'القنطرة شرق', 'جلبانة', 'القنطرة شرق - جلبانة', BOSTA_CATEGORY_ADMIN],
  [8, 'الإسماعيلية', 'القنطرة شرق', 'بالوظة', 'القنطرة شرق - بالوظة', BOSTA_CATEGORY_ADMIN],
  [9, 'الإسماعيلية', 'القنطرة شرق', 'الأبطال', 'القنطرة شرق - الأبطال', BOSTA_CATEGORY_ADMIN],
  [10, 'الإسماعيلية', 'التل الكبير', 'القصاصين الجديدة (الظهير الصحراوي)', 'التل الكبير - القصاصين الجديدة (الظهير الصحراوي)', BOSTA_CATEGORY_DESERT_ROADS],
  [11, 'الإسماعيلية', 'فايد', 'فنارة وكسفريت', 'فايد - فنارة وكسفريت', BOSTA_CATEGORY_DESERT_ROADS],
  [12, 'الأقصر', 'أرمنت', 'الرزيقات بحري وقبلي', 'أرمنت - الرزيقات بحري وقبلي', BOSTA_CATEGORY_ADMIN],
  [13, 'الأقصر', 'أرمنت', 'المحاميد', 'أرمنت - المحاميد', BOSTA_CATEGORY_ADMIN],
  [14, 'الأقصر', 'القرنة', 'حاجر الضبعية', 'القرنة - حاجر الضبعية', BOSTA_CATEGORY_ADMIN],
  [15, 'الأقصر', 'القرنة', 'المريس', 'القرنة - المريس', BOSTA_CATEGORY_ADMIN],
  [16, 'الأقصر', 'الطود', 'العديسات بحري وقبلي', 'الطود - العديسات بحري وقبلي', BOSTA_CATEGORY_ADMIN],
  [17, 'الأقصر', 'الزينية', 'العشي والمدامود', 'الزينية - العشي والمدامود', BOSTA_CATEGORY_ADMIN],
  [18, 'البحر الأحمر', 'رأس غارب', 'الزعفرانة', 'رأس غارب - الزعفرانة', BOSTA_CATEGORY_DESERT_ROADS],
  [19, 'البحر الأحمر', 'سفاجا', 'طريق سفاجا قنا الصحراوي', 'سفاجا - طريق سفاجا قنا الصحراوي', BOSTA_CATEGORY_DESERT_ROADS],
  [20, 'البحر الأحمر', 'القصير', '—', 'القصير', BOSTA_CATEGORY_DESERT_ROADS],
  [21, 'البحر الأحمر', 'مرسى علم', '—', 'مرسى علم', BOSTA_CATEGORY_DESERT_ROADS],
  [22, 'البحر الأحمر', 'شلاتين', '—', 'شلاتين', BOSTA_CATEGORY_DESERT_ROADS],
  [23, 'البحر الأحمر', 'حلايب', '—', 'حلايب', BOSTA_CATEGORY_DESERT_ROADS],
  [24, 'البحيرة', 'وادي النطرون', 'قرى الخريجين', 'وادي النطرون - قرى الخريجين', BOSTA_CATEGORY_DESERT_ROADS],
  [25, 'البحيرة', 'وادي النطرون', 'طريق العلمين الصحراوي', 'وادي النطرون - طريق العلمين الصحراوي', BOSTA_CATEGORY_DESERT_ROADS],
  [26, 'البحيرة', 'بدر', 'مديرية التحرير الجنوبية', 'بدر - مديرية التحرير الجنوبية', BOSTA_CATEGORY_ADMIN],
  [27, 'البحيرة', 'النوبارية الجديدة', 'قرى البنجر', 'النوبارية الجديدة - قرى البنجر', BOSTA_CATEGORY_ADMIN],
  [28, 'البحيرة', 'إدكو', 'المعدية والمناطق الساحلية', 'إدكو - المعدية والمناطق الساحلية', BOSTA_CATEGORY_DESERT_ROADS],
  [29, 'البحيرة', 'رشيد', 'برج رشيد ومطوبس', 'رشيد - برج رشيد ومطوبس', BOSTA_CATEGORY_DESERT_ROADS],
  [30, 'البحيرة', 'حوش عيسى', 'الظهير الصحراوي', 'حوش عيسى - الظهير الصحراوي', BOSTA_CATEGORY_DESERT_ROADS],
  [31, 'الجيزة', 'الواحات البحرية', 'الباويطي', 'الواحات البحرية - الباويطي', BOSTA_CATEGORY_DESERT_ROADS],
  [32, 'الجيزة', 'الواحات البحرية', 'منديشة والقصر', 'الواحات البحرية - منديشة والقصر', BOSTA_CATEGORY_DESERT_ROADS],
  [33, 'الجيزة', 'أطفيح', 'الكريمات والبرمبل', 'أطفيح - الكريمات والبرمبل', BOSTA_CATEGORY_ADMIN],
  [34, 'الجيزة', 'الصف', 'غمازة والودي', 'الصف - غمازة والودي', BOSTA_CATEGORY_ADMIN],
  [35, 'الجيزة', 'منشأة القناطر', 'وردان وبني سلامة', 'منشأة القناطر - وردان وبني سلامة', BOSTA_CATEGORY_ADMIN],
  [36, 'الجيزة', 'طريق مصر إسكندرية الصحراوي (بعد الكيلو 55)', '—', 'طريق مصر إسكندرية الصحراوي (بعد الكيلو 55)', BOSTA_CATEGORY_DESERT_ROADS],
  [37, 'الجيزة', 'طريق الواحات الصحراوي (بعد أكتوبر)', '—', 'طريق الواحات الصحراوي (بعد أكتوبر)', BOSTA_CATEGORY_DESERT_ROADS],
  [38, 'الشرقية', 'الحسينية', 'صان الحجر', 'الحسينية - صان الحجر', BOSTA_CATEGORY_ADMIN],
  [39, 'الشرقية', 'الحسينية', 'منشأة أبو عمر', 'الحسينية - منشأة أبو عمر', BOSTA_CATEGORY_ADMIN],
  [40, 'الشرقية', 'الحسينية', 'بحر البقر', 'الحسينية - بحر البقر', BOSTA_CATEGORY_ADMIN],
  [41, 'الشرقية', 'الصالحية الجديدة', 'الظهير الصحراوي', 'الصالحية الجديدة - الظهير الصحراوي', BOSTA_CATEGORY_DESERT_ROADS],
  [42, 'الشرقية', 'بلبيس', 'طريق بلبيس العاشر الصحراوي', 'بلبيس - طريق بلبيس العاشر الصحراوي', BOSTA_CATEGORY_DESERT_ROADS],
  [43, 'الشرقية', 'أبو حماد', 'العباسة والظهير الصحراوي', 'أبو حماد - العباسة والظهير الصحراوي', BOSTA_CATEGORY_ADMIN],
  [44, 'الفيوم', 'يوسف الصديق', 'وادي الريان', 'يوسف الصديق - وادي الريان', BOSTA_CATEGORY_DESERT_ROADS],
  [45, 'الفيوم', 'يوسف الصديق', 'قارون والمشرك قبلي', 'يوسف الصديق - قارون والمشرك قبلي', BOSTA_CATEGORY_ADMIN],
  [46, 'الفيوم', 'طامية', 'كوم أوشيم (الظهير الصحراوي)', 'طامية - كوم أوشيم (الظهير الصحراوي)', BOSTA_CATEGORY_DESERT_ROADS],
  [47, 'الفيوم', 'إطسا', 'الغرق وقلمشاه', 'إطسا - الغرق وقلمشاه', BOSTA_CATEGORY_ADMIN],
  [48, 'الفيوم', 'سنورس', 'سنهور البحرية والقبلية', 'سنورس - سنهور البحرية والقبلية', BOSTA_CATEGORY_ADMIN],
  [49, 'القاهرة', 'طريق القاهرة السويس الصحراوي (بعد مدينتي)', '—', 'طريق القاهرة السويس الصحراوي (بعد مدينتي)', BOSTA_CATEGORY_DESERT_ROADS],
  [50, 'القاهرة', 'طريق القاهرة العين السخنة (بعد بوابات القطامية)', '—', 'طريق القاهرة العين السخنة (بعد بوابات القطامية)', BOSTA_CATEGORY_DESERT_ROADS],
  [51, 'القاهرة', '15 مايو', 'الامتداد الجنوبي والظهير الصحراوي', '15 مايو - الامتداد الجنوبي والظهير الصحراوي', BOSTA_CATEGORY_DESERT_ROADS],
  [52, 'القاهرة', 'التبين', 'حلوان (المناطق الصناعية الجنوبية)', 'التبين - حلوان (المناطق الصناعية الجنوبية)', BOSTA_CATEGORY_ADMIN],
  [53, 'المنيا', 'سمالوط', 'قريه 1', 'سمالوط - قريه 1', BOSTA_CATEGORY_ADMIN],
  [54, 'المنيا', 'سمالوط', 'قريه 2', 'سمالوط - قريه 2', BOSTA_CATEGORY_ADMIN],
  [55, 'المنيا', 'سمالوط', 'قريه 3', 'سمالوط - قريه 3', BOSTA_CATEGORY_ADMIN],
  [56, 'المنيا', 'سمالوط', 'قريه 4', 'سمالوط - قريه 4', BOSTA_CATEGORY_ADMIN],
  [57, 'المنيا', 'سمالوط', 'قريه 8', 'سمالوط - قريه 8', BOSTA_CATEGORY_ADMIN],
  [58, 'بني سويف', 'الفشن', 'ابوسالم', 'الفشن - ابوسالم', BOSTA_CATEGORY_ADMIN],
  [59, 'بني سويف', 'الفشن', 'الظهير الصحراوي الغربي', 'الفشن - الظهير الصحراوي الغربي', BOSTA_CATEGORY_DESERT_ROADS],
  [60, 'بني سويف', 'الفشن', 'صالح فريد', 'الفشن - صالح فريد', BOSTA_CATEGORY_ADMIN],
  [61, 'بني سويف', 'الفشن', 'عزبة البحاروة', 'الفشن - عزبة البحاروة', BOSTA_CATEGORY_ADMIN],
  [62, 'بني سويف', 'الفشن', 'قرية 1 (الفشن)', 'الفشن - قرية 1 (الفشن)', BOSTA_CATEGORY_ADMIN],
  [63, 'بني سويف', 'الفشن', 'قرية 2 (الفشن)', 'الفشن - قرية 2 (الفشن)', BOSTA_CATEGORY_ADMIN],
  [64, 'بني سويف', 'الفشن', 'ماركو', 'الفشن - ماركو', BOSTA_CATEGORY_ADMIN],
  [65, 'بني سويف', 'الفشن', 'نجع حمد', 'الفشن - نجع حمد', BOSTA_CATEGORY_ADMIN],
  [66, 'بني سويف', 'الواسطي', 'البرمبل', 'الواسطي - البرمبل', BOSTA_CATEGORY_ADMIN],
  [67, 'بني سويف', 'الواسطي', 'الصحراوي الغربي', 'الواسطي - الصحراوي الغربي', BOSTA_CATEGORY_DESERT_ROADS],
  [68, 'بني سويف', 'الواسطي', 'الكريمات', 'الواسطي - الكريمات', BOSTA_CATEGORY_ADMIN],
  [69, 'بني سويف', 'الواسطي', 'صول والنواميس', 'الواسطي - صول والنواميس', BOSTA_CATEGORY_ADMIN],
  [70, 'بني سويف', 'الواسطي', 'منتج الاسيوطي', 'الواسطي - منتج الاسيوطي', BOSTA_CATEGORY_ADMIN],
  [71, 'بني سويف', 'اهناسيا', 'الانصاري', 'اهناسيا - الانصاري', BOSTA_CATEGORY_ADMIN],
  [72, 'بني سويف', 'اهناسيا', 'البهسمون', 'اهناسيا - البهسمون', BOSTA_CATEGORY_ADMIN],
  [73, 'بني سويف', 'اهناسيا', 'سدمنت بعد الكمين', 'اهناسيا - سدمنت بعد الكمين', BOSTA_CATEGORY_ADMIN],
  [74, 'بني سويف', 'اهناسيا', 'طما فيوم', 'اهناسيا - طما فيوم', BOSTA_CATEGORY_ADMIN],
  [75, 'بني سويف', 'اهناسيا', 'عزبة الطيور', 'اهناسيا - عزبة الطيور', BOSTA_CATEGORY_ADMIN],
  [76, 'بني سويف', 'اهناسيا', 'معصرة نعسان', 'اهناسيا - معصرة نعسان', BOSTA_CATEGORY_ADMIN],
  [77, 'بني سويف', 'اهناسيا', 'منيل غيضان', 'اهناسيا - منيل غيضان', BOSTA_CATEGORY_ADMIN],
  [78, 'بني سويف', 'اهناسيا', 'نزلة خلف', 'اهناسيا - نزلة خلف', BOSTA_CATEGORY_ADMIN],
  [79, 'بني سويف', 'ببا', 'جبل النور', 'ببا - جبل النور', BOSTA_CATEGORY_ADMIN],
  [80, 'بني سويف', 'ببا', 'غياضة الشرقية', 'ببا - غياضة الشرقية', BOSTA_CATEGORY_ADMIN],
  [81, 'بني سويف', 'بني سويف', 'ابوصالح', 'بني سويف - ابوصالح', BOSTA_CATEGORY_ADMIN],
  [82, 'بني سويف', 'بني سويف', 'الظهير الصحراوي', 'بني سويف - الظهير الصحراوي', BOSTA_CATEGORY_DESERT_ROADS],
  [83, 'بني سويف', 'بني سويف', 'القرية الذكية (بني سويف)', 'بني سويف - القرية الذكية (بني سويف)', BOSTA_CATEGORY_ADMIN],
  [84, 'بني سويف', 'بني سويف', 'عزبة علي حمودة', 'بني سويف - عزبة علي حمودة', BOSTA_CATEGORY_ADMIN],
  [85, 'بني سويف', 'بني سويف', 'مصنع الحديد والاسمنت', 'بني سويف - مصنع الحديد والاسمنت', BOSTA_CATEGORY_ADMIN],
  [86, 'بني سويف', 'سمسطا', 'الريغة', 'سمسطا - الريغة', BOSTA_CATEGORY_ADMIN],
  [87, 'بني سويف', 'سمسطا', 'الظهير الصحراوي الغربي', 'سمسطا - الظهير الصحراوي الغربي', BOSTA_CATEGORY_DESERT_ROADS],
  [88, 'بني سويف', 'سمسطا', 'قرية 1 (سمسطا)', 'سمسطا - قرية 1 (سمسطا)', BOSTA_CATEGORY_ADMIN],
  [89, 'بني سويف', 'سمسطا', 'قرية 2 (سمسطا)', 'سمسطا - قرية 2 (سمسطا)', BOSTA_CATEGORY_ADMIN],
  [90, 'بني سويف', 'سمسطا', 'معجون', 'سمسطا - معجون', BOSTA_CATEGORY_ADMIN],
  [91, 'بني سويف', 'مركز بني سويف', 'سنور', 'مركز بني سويف - سنور', BOSTA_CATEGORY_ADMIN],
  [92, 'بني سويف', 'مركز ناصر', 'الجرابعة', 'مركز ناصر - الجرابعة', BOSTA_CATEGORY_ADMIN],
  [93, 'بني سويف', 'مركز ناصر', 'الحرجة', 'مركز ناصر - الحرجة', BOSTA_CATEGORY_ADMIN],
  [94, 'بني سويف', 'مركز ناصر', 'بني خليفة', 'مركز ناصر - بني خليفة', BOSTA_CATEGORY_ADMIN],
  [95, 'بور سعيد', 'شرق التفريعه', '—', 'شرق التفريعه', BOSTA_CATEGORY_DESERT_ROADS],
  [96, 'بور سعيد', 'قسم ثاني الجنوب', 'الديبه', 'قسم ثاني الجنوب - الديبه', BOSTA_CATEGORY_ADMIN],
  [97, 'جنوب سيناء', 'سانت كاترين', '—', 'سانت كاترين', BOSTA_CATEGORY_ADMIN],
  [98, 'جنوب سيناء', 'طابا', '—', 'طابا', BOSTA_CATEGORY_DESERT_ROADS],
  [99, 'سوهاج', 'البلينا', 'الحلافي', 'البلينا - الحلافي', BOSTA_CATEGORY_ADMIN],
  [100, 'سوهاج', 'البلينا', 'الساحل البحري', 'البلينا - الساحل البحري', BOSTA_CATEGORY_DESERT_ROADS],
  [101, 'سوهاج', 'البلينا', 'الساحل القبلي', 'البلينا - الساحل القبلي', BOSTA_CATEGORY_ADMIN],
  [102, 'سوهاج', 'المنشاه', 'جزيرة المنتصر', 'المنشاه - جزيرة المنتصر', BOSTA_CATEGORY_ADMIN],
  [103, 'سوهاج', 'جرجا', 'بيت علام', 'جرجا - بيت علام', BOSTA_CATEGORY_ADMIN],
  [104, 'سوهاج', 'دار السلام', 'البلابيش المستجده', 'دار السلام - البلابيش المستجده', BOSTA_CATEGORY_ADMIN],
  [105, 'سوهاج', 'دار السلام', 'القوصة', 'دار السلام - القوصة', BOSTA_CATEGORY_ADMIN],
  [106, 'سوهاج', 'طهطا', 'الجبيرات', 'طهطا - الجبيرات', BOSTA_CATEGORY_ADMIN],
  [107, 'سوهاج', 'طهطا', 'المدينة الصناعية', 'طهطا - المدينة الصناعية', BOSTA_CATEGORY_ADMIN],
  [108, 'سوهاج', 'طهطا', 'جزيرة الجبيرات', 'طهطا - جزيرة الجبيرات', BOSTA_CATEGORY_ADMIN],
  [109, 'سوهاج', 'طهطا', 'نجع الصوابر', 'طهطا - نجع الصوابر', BOSTA_CATEGORY_ADMIN],
  [110, 'شمال سيناء', 'العريش', '—', 'العريش', BOSTA_CATEGORY_DESERT_ROADS],
  [111, 'قنا', 'اسنا', 'توماس 1', 'اسنا - توماس 1', BOSTA_CATEGORY_ADMIN],
  [112, 'قنا', 'اسنا', 'توماس 2', 'اسنا - توماس 2', BOSTA_CATEGORY_ADMIN],
  [113, 'قنا', 'اسنا', 'توماس 3', 'اسنا - توماس 3', BOSTA_CATEGORY_ADMIN],
  [114, 'قنا', 'اسنا', 'حواجر اسنا', 'اسنا - حواجر اسنا', BOSTA_CATEGORY_ADMIN],
  [115, 'قنا', 'الوقف', 'جزيره العبل', 'الوقف - جزيره العبل', BOSTA_CATEGORY_ADMIN],
  [116, 'قنا', 'دشنا', 'ابو دياب شرق', 'دشنا - ابو دياب شرق', BOSTA_CATEGORY_ADMIN],
  [117, 'قنا', 'دشنا', 'ابومناع غرب', 'دشنا - ابومناع غرب', BOSTA_CATEGORY_ADMIN],
  [118, 'قنا', 'دشنا', 'الحجيرات', 'دشنا - الحجيرات', BOSTA_CATEGORY_ADMIN],
  [119, 'قنا', 'دشنا', 'الدبيات', 'دشنا - الدبيات', BOSTA_CATEGORY_ADMIN],
  [120, 'قنا', 'دشنا', 'السمطه', 'دشنا - السمطه', BOSTA_CATEGORY_ADMIN],
  [121, 'قنا', 'دشنا', 'الميات', 'دشنا - الميات', BOSTA_CATEGORY_ADMIN],
  [122, 'قنا', 'دشنا', 'اولاد ابواسماعيل', 'دشنا - اولاد ابواسماعيل', BOSTA_CATEGORY_ADMIN],
  [123, 'قنا', 'دشنا', 'جزيره الحمودي', 'دشنا - جزيره الحمودي', BOSTA_CATEGORY_ADMIN],
  [124, 'قنا', 'دشنا', 'دشنا نجع عزوز', 'دشنا - دشنا نجع عزوز', BOSTA_CATEGORY_ADMIN],
  [125, 'قنا', 'دشنا', 'نجع الجامع', 'دشنا - نجع الجامع', BOSTA_CATEGORY_ADMIN],
  [126, 'قنا', 'دشنا', 'نجع سمرة', 'دشنا - نجع سمرة', BOSTA_CATEGORY_ADMIN],
  [127, 'قنا', 'قوص', 'العقب', 'قوص - العقب', BOSTA_CATEGORY_ADMIN],
  [128, 'قنا', 'قوص', 'قرية العياشا', 'قوص - قرية العياشا', BOSTA_CATEGORY_ADMIN],
  [129, 'قنا', 'قوص', 'قرية خزام', 'قوص - قرية خزام', BOSTA_CATEGORY_ADMIN],
  [130, 'قنا', 'قوص', 'نجع ابو الجود', 'قوص - نجع ابو الجود', BOSTA_CATEGORY_ADMIN],
  [131, 'قنا', 'نقاده', 'الحاجر', 'نقاده - الحاجر', BOSTA_CATEGORY_ADMIN],
  [132, 'قنا', 'نقاده', 'الحرازات', 'نقاده - الحرازات', BOSTA_CATEGORY_ADMIN],
  [133, 'قنا', 'نقاده', 'العربات', 'نقاده - العربات', BOSTA_CATEGORY_ADMIN],
  [134, 'قنا', 'نقاده', 'المنشيه', 'نقاده - المنشيه', BOSTA_CATEGORY_ADMIN],
  [135, 'قنا', 'نقاده', 'بشلاو', 'نقاده - بشلاو', BOSTA_CATEGORY_ADMIN],
  [136, 'قنا', 'نقاده', 'دنفيق', 'نقاده - دنفيق', BOSTA_CATEGORY_ADMIN],
  [137, 'قنا', 'نقاده', 'صوص', 'نقاده - صوص', BOSTA_CATEGORY_ADMIN],
  [138, 'قنا', 'نقاده', 'قرية اسمنت', 'نقاده - قرية اسمنت', BOSTA_CATEGORY_ADMIN],
  [139, 'قنا', 'نقاده', 'نقاده الأوسط قمولا القريه', 'نقاده - نقاده الأوسط قمولا القريه', BOSTA_CATEGORY_ADMIN],
  [140, 'قنا', 'نقاده', 'نقاده العربات', 'نقاده - نقاده العربات', BOSTA_CATEGORY_ADMIN],
  [141, 'كفر الشيخ', 'الحامول', 'ابعاده 75', 'الحامول - ابعاده 75', BOSTA_CATEGORY_ADMIN],
  [142, 'كفر الشيخ', 'الحامول', 'الجديه 45', 'الحامول - الجديه 45', BOSTA_CATEGORY_ADMIN],
  [143, 'كفر الشيخ', 'الحامول', 'الجديه 62', 'الحامول - الجديه 62', BOSTA_CATEGORY_ADMIN],
  [144, 'كفر الشيخ', 'الحامول', 'الحفير', 'الحامول - الحفير', BOSTA_CATEGORY_ADMIN],
  [145, 'كفر الشيخ', 'الحامول', 'المظله', 'الحامول - المظله', BOSTA_CATEGORY_ADMIN],
  [146, 'كفر الشيخ', 'الحامول', 'المظله 42', 'الحامول - المظله 42', BOSTA_CATEGORY_ADMIN],
  [147, 'كفر الشيخ', 'الحامول', 'المظله 77', 'الحامول - المظله 77', BOSTA_CATEGORY_ADMIN],
  [148, 'كفر الشيخ', 'الحامول', 'المظله 87', 'الحامول - المظله 87', BOSTA_CATEGORY_ADMIN],
  [149, 'كفر الشيخ', 'الحامول', 'تعاون', 'الحامول - تعاون', BOSTA_CATEGORY_ADMIN],
  [150, 'كفر الشيخ', 'الحامول', 'طريق ابو سكين', 'الحامول - طريق ابو سكين', BOSTA_CATEGORY_DESERT_ROADS],
  [151, 'كفر الشيخ', 'الحامول', 'عزبه ابو سارى', 'الحامول - عزبه ابو سارى', BOSTA_CATEGORY_ADMIN],
  [152, 'كفر الشيخ', 'الحامول', 'عزبه التله', 'الحامول - عزبه التله', BOSTA_CATEGORY_ADMIN],
  [153, 'كفر الشيخ', 'الحامول', 'قريه 11', 'الحامول - قريه 11', BOSTA_CATEGORY_ADMIN],
  [154, 'كفر الشيخ', 'الحامول', 'قريه 12', 'الحامول - قريه 12', BOSTA_CATEGORY_ADMIN],
  [155, 'كفر الشيخ', 'الحامول', 'قريه 17', 'الحامول - قريه 17', BOSTA_CATEGORY_ADMIN],
  [156, 'كفر الشيخ', 'الحامول', 'قريه 2', 'الحامول - قريه 2', BOSTA_CATEGORY_ADMIN],
  [157, 'كفر الشيخ', 'الحامول', 'قريه 6', 'الحامول - قريه 6', BOSTA_CATEGORY_ADMIN],
  [158, 'كفر الشيخ', 'الحامول', 'قريه 82', 'الحامول - قريه 82', BOSTA_CATEGORY_ADMIN],
  [159, 'كفر الشيخ', 'الحامول', 'قريه الطيبه', 'الحامول - قريه الطيبه', BOSTA_CATEGORY_ADMIN],
  [160, 'كفر الشيخ', 'الحامول', 'محطه 5', 'الحامول - محطه 5', BOSTA_CATEGORY_ADMIN],
  [161, 'كفر الشيخ', 'الرياض', 'الخريجين', 'الرياض - الخريجين', BOSTA_CATEGORY_ADMIN],
  [162, 'كفر الشيخ', 'الرياض', 'الدرملى', 'الرياض - الدرملى', BOSTA_CATEGORY_ADMIN],
  [163, 'كفر الشيخ', 'الرياض', 'الفيروز', 'الرياض - الفيروز', BOSTA_CATEGORY_ADMIN],
  [164, 'كفر الشيخ', 'الرياض', 'القادسيه', 'الرياض - القادسيه', BOSTA_CATEGORY_ADMIN],
  [165, 'كفر الشيخ', 'الرياض', 'قريه 2', 'الرياض - قريه 2', BOSTA_CATEGORY_ADMIN],
  [166, 'كفر الشيخ', 'الرياض', 'قريه 49', 'الرياض - قريه 49', BOSTA_CATEGORY_ADMIN],
  [167, 'كفر الشيخ', 'الرياض', 'قريه 6 خريجين', 'الرياض - قريه 6 خريجين', BOSTA_CATEGORY_ADMIN],
  [168, 'كفر الشيخ', 'الرياض', 'قريه 69', 'الرياض - قريه 69', BOSTA_CATEGORY_ADMIN],
  [169, 'كفر الشيخ', 'الرياض', 'قريه طلعت', 'الرياض - قريه طلعت', BOSTA_CATEGORY_ADMIN],
  [170, 'كفر الشيخ', 'الرياض', 'قريه 5', 'الرياض - قريه 5', BOSTA_CATEGORY_ADMIN],
  [171, 'كفر الشيخ', 'بلطيم', 'العاقوله', 'بلطيم - العاقوله', BOSTA_CATEGORY_DESERT_ROADS],
  [172, 'كفر الشيخ', 'بلطيم', 'المساكين', 'بلطيم - المساكين', BOSTA_CATEGORY_DESERT_ROADS],
  [173, 'كفر الشيخ', 'بلطيم', 'المنشيه الجديده', 'بلطيم - المنشيه الجديده', BOSTA_CATEGORY_DESERT_ROADS],
  [174, 'كفر الشيخ', 'بلطيم', 'النجارين', 'بلطيم - النجارين', BOSTA_CATEGORY_DESERT_ROADS],
  [175, 'كفر الشيخ', 'بلطيم', 'قريه الصيادله', 'بلطيم - قريه الصيادله', BOSTA_CATEGORY_DESERT_ROADS],
  [176, 'كفر الشيخ', 'بيلا', 'روس الفرخ', 'بيلا - روس الفرخ', BOSTA_CATEGORY_ADMIN],
  [177, 'كفر الشيخ', 'بيلا', 'قريه الترزى', 'بيلا - قريه الترزى', BOSTA_CATEGORY_ADMIN],
  [178, 'كفر الشيخ', 'بيلا', 'كفر قته', 'بيلا - كفر قته', BOSTA_CATEGORY_ADMIN],
  [179, 'كفر الشيخ', 'بيلا', 'مضرب الجرن', 'بيلا - مضرب الجرن', BOSTA_CATEGORY_ADMIN],
  [180, 'كفر الشيخ', 'دسوق', 'عزبه طاهر', 'دسوق - عزبه طاهر', BOSTA_CATEGORY_ADMIN],
  [181, 'كفر الشيخ', 'سيدي سالم', 'البناض', 'سيدي سالم - البناض', BOSTA_CATEGORY_ADMIN],
  [182, 'كفر الشيخ', 'سيدي سالم', 'الروضه', 'سيدي سالم - الروضه', BOSTA_CATEGORY_ADMIN],
  [183, 'كفر الشيخ', 'سيدي سالم', 'السبعين', 'سيدي سالم - السبعين', BOSTA_CATEGORY_ADMIN],
  [184, 'كفر الشيخ', 'سيدي سالم', 'الشخلوبه', 'سيدي سالم - الشخلوبه', BOSTA_CATEGORY_ADMIN],
  [185, 'كفر الشيخ', 'سيدي سالم', 'الغبايشه', 'سيدي سالم - الغبايشه', BOSTA_CATEGORY_ADMIN],
  [186, 'كفر الشيخ', 'سيدي سالم', 'الفقهاء البحريه', 'سيدي سالم - الفقهاء البحريه', BOSTA_CATEGORY_ADMIN],
  [187, 'كفر الشيخ', 'سيدي سالم', 'القواسم', 'سيدي سالم - القواسم', BOSTA_CATEGORY_ADMIN],
  [188, 'كفر الشيخ', 'سيدي سالم', 'الملاحه', 'سيدي سالم - الملاحه', BOSTA_CATEGORY_ADMIN],
  [189, 'كفر الشيخ', 'سيدي سالم', 'زبده البحريه', 'سيدي سالم - زبده البحريه', BOSTA_CATEGORY_ADMIN],
  [190, 'كفر الشيخ', 'سيدي سالم', 'شوغى', 'سيدي سالم - شوغى', BOSTA_CATEGORY_ADMIN],
  [191, 'كفر الشيخ', 'سيدي سالم', 'عزبه جابر', 'سيدي سالم - عزبه جابر', BOSTA_CATEGORY_ADMIN],
  [192, 'كفر الشيخ', 'سيدي سالم', 'عزبه جادالله', 'سيدي سالم - عزبه جادالله', BOSTA_CATEGORY_ADMIN],
  [193, 'كفر الشيخ', 'سيدي سالم', 'فرش بركات', 'سيدي سالم - فرش بركات', BOSTA_CATEGORY_ADMIN],
  [194, 'كفر الشيخ', 'سيدي سالم', 'قريه بهنسى الفقى', 'سيدي سالم - قريه بهنسى الفقى', BOSTA_CATEGORY_ADMIN],
  [195, 'كفر الشيخ', 'سيدي سالم', 'قريه ع الباعث الفقى', 'سيدي سالم - قريه ع الباعث الفقى', BOSTA_CATEGORY_ADMIN],
  [196, 'كفر الشيخ', 'سيدي سالم', 'كوم الدهب', 'سيدي سالم - كوم الدهب', BOSTA_CATEGORY_ADMIN],
  [197, 'كفر الشيخ', 'قلين', 'كفر سليط', 'قلين - كفر سليط', BOSTA_CATEGORY_ADMIN],
  [198, 'كفر الشيخ', 'كفر الشيخ', 'شركه الكهرباء', 'كفر الشيخ - شركه الكهرباء', BOSTA_CATEGORY_ADMIN],
  [199, 'كفر الشيخ', 'كفر الشيخ', 'قريه 3 - الدرملى', 'كفر الشيخ - قريه 3 - الدرملى', BOSTA_CATEGORY_ADMIN],
  [200, 'كفر الشيخ', 'كفر الشيخ', 'قريه 3 - الفيروز', 'كفر الشيخ - قريه 3 - الفيروز', BOSTA_CATEGORY_ADMIN],
  [201, 'كفر الشيخ', 'كفر الشيخ', 'قريه 6 خريجين - القادسيه', 'كفر الشيخ - قريه 6 خريجين - القادسيه', BOSTA_CATEGORY_ADMIN],
  [202, 'كفر الشيخ', 'مطوبس', 'ابو خشبه', 'مطوبس - ابو خشبه', BOSTA_CATEGORY_ADMIN],
  [203, 'كفر الشيخ', 'مطوبس', 'ابو دنيا', 'مطوبس - ابو دنيا', BOSTA_CATEGORY_ADMIN],
  [204, 'كفر الشيخ', 'مطوبس', 'البراجه', 'مطوبس - البراجه', BOSTA_CATEGORY_ADMIN],
  [205, 'كفر الشيخ', 'مطوبس', 'البرانشه', 'مطوبس - البرانشه', BOSTA_CATEGORY_ADMIN],
  [206, 'كفر الشيخ', 'مطوبس', 'البصراط', 'مطوبس - البصراط', BOSTA_CATEGORY_ADMIN],
  [207, 'كفر الشيخ', 'مطوبس', 'الجاهل', 'مطوبس - الجاهل', BOSTA_CATEGORY_ADMIN],
  [208, 'كفر الشيخ', 'مطوبس', 'الدوايده', 'مطوبس - الدوايده', BOSTA_CATEGORY_ADMIN],
  [209, 'كفر الشيخ', 'مطوبس', 'السعاده', 'مطوبس - السعاده', BOSTA_CATEGORY_ADMIN],
  [210, 'كفر الشيخ', 'مطوبس', 'السد البدوى', 'مطوبس - السد البدوى', BOSTA_CATEGORY_ADMIN],
  [211, 'كفر الشيخ', 'مطوبس', 'الغلائسه', 'مطوبس - الغلائسه', BOSTA_CATEGORY_ADMIN],
  [212, 'كفر الشيخ', 'مطوبس', 'الكشايكه', 'مطوبس - الكشايكه', BOSTA_CATEGORY_ADMIN],
  [213, 'كفر الشيخ', 'مطوبس', 'الملاوح', 'مطوبس - الملاوح', BOSTA_CATEGORY_ADMIN],
  [214, 'كفر الشيخ', 'مطوبس', 'المنطقه الصناعيه', 'مطوبس - المنطقه الصناعيه', BOSTA_CATEGORY_ADMIN],
  [215, 'كفر الشيخ', 'مطوبس', 'برج مغيزل', 'مطوبس - برج مغيزل', BOSTA_CATEGORY_DESERT_ROADS],
  [216, 'كفر الشيخ', 'مطوبس', 'بركه غليون', 'مطوبس - بركه غليون', BOSTA_CATEGORY_DESERT_ROADS],
  [217, 'كفر الشيخ', 'مطوبس', 'عزبه الشاعر', 'مطوبس - عزبه الشاعر', BOSTA_CATEGORY_ADMIN],
  [218, 'كفر الشيخ', 'مطوبس', 'عزبه سلام', 'مطوبس - عزبه سلام', BOSTA_CATEGORY_ADMIN],
  [219, 'كفر الشيخ', 'مطوبس', 'قابل', 'مطوبس - قابل', BOSTA_CATEGORY_ADMIN],
  [220, 'كفر الشيخ', 'مطوبس', 'قريه الروس', 'مطوبس - قريه الروس', BOSTA_CATEGORY_ADMIN],
  [221, 'كفر الشيخ', 'مطوبس', 'قريه الفار', 'مطوبس - قريه الفار', BOSTA_CATEGORY_ADMIN],
  [222, 'كفر الشيخ', 'مطوبس', 'قريه النور', 'مطوبس - قريه النور', BOSTA_CATEGORY_ADMIN],
  [223, 'كفر الشيخ', 'مطوبس', 'قريه الهوكس', 'مطوبس - قريه الهوكس', BOSTA_CATEGORY_ADMIN],
  [224, 'كفر الشيخ', 'مطوبس', 'قومسيون شرق', 'مطوبس - قومسيون شرق', BOSTA_CATEGORY_ADMIN],
  [225, 'كفر الشيخ', 'مطوبس', 'كوم دمسس', 'مطوبس - كوم دمسس', BOSTA_CATEGORY_ADMIN],
  [226, 'كفر الشيخ', 'مطوبس', 'معديه رشيد', 'مطوبس - معديه رشيد', BOSTA_CATEGORY_ADMIN],
  [227, 'كفر الشيخ', 'مطوبس', 'معديه مهدي', 'مطوبس - معديه مهدي', BOSTA_CATEGORY_ADMIN],
  [228, 'كفر الشيخ', 'مطوبس', 'وقف قبلي', 'مطوبس - وقف قبلي', BOSTA_CATEGORY_ADMIN],
  [229, 'مرسي مطروح', 'الحمام', '—', 'الحمام', BOSTA_CATEGORY_DESERT_ROADS],
  [230, 'مرسي مطروح', 'السلوم', '—', 'السلوم', BOSTA_CATEGORY_DESERT_ROADS],
  [231, 'مرسي مطروح', 'العلمين', 'الحي اللاتيني', 'العلمين - الحي اللاتيني', BOSTA_CATEGORY_DESERT_ROADS],
  [232, 'مرسي مطروح', 'النجيله', '—', 'النجيله', BOSTA_CATEGORY_DESERT_ROADS],
  [233, 'مرسي مطروح', 'براني', '—', 'براني', BOSTA_CATEGORY_DESERT_ROADS],
  [234, 'مرسي مطروح', 'سيدي براني', '—', 'سيدي براني', BOSTA_CATEGORY_DESERT_ROADS],
  [235, 'مرسي مطروح', 'سيوه', '—', 'سيوه', BOSTA_CATEGORY_DESERT_ROADS],
  [236, 'مرسي مطروح', 'مرسي مطروح', 'المثاني', 'مرسي مطروح - المثاني', BOSTA_CATEGORY_ADMIN],
  [237, 'مرسي مطروح', 'مرسي مطروح', 'اولاد مرعي', 'مرسي مطروح - اولاد مرعي', BOSTA_CATEGORY_ADMIN],
  [238, 'مرسي مطروح', 'مرسي مطروح', 'وادي الرمل', 'مرسي مطروح - وادي الرمل', BOSTA_CATEGORY_ADMIN],
];

export const DEFAULT_BOSTA_OUT_OF_COVERAGE_AREAS: BostaOutOfCoverageArea[] = RAW_DEFAULT_BOSTA_ROWS.map(
  ([idx, governorate, center, area, fullName, category]) => ({
    id: `bosta_ooc_${idx}`,
    governorate,
    center,
    area,
    fullName,
    category,
    source: 'default',
  })
);

const ARABIC_INDIC_DIGITS_MAP: Record<string, string> = {
  '٠': '0',
  '١': '1',
  '٢': '2',
  '٣': '3',
  '٤': '4',
  '٥': '5',
  '٦': '6',
  '٧': '7',
  '٨': '8',
  '٩': '9',
};

export function normalizeArabicGeoText(value?: string | null): string {
  if (!value) return '';
  return String(value)
    .toLowerCase()
    .replace(/[٠-٩]/g, (d) => ARABIC_INDIC_DIGITS_MAP[d] ?? d)
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '') // strip diacritics & tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىي]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[—–\-_/\\()[\]{}.,،:;!؟?"'`~+]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const GOVERNORATE_CANONICAL_ENTRIES: Array<[string, string[]]> = [
  ['الاسكندريه', ['الاسكندريه', 'اسكندريه', 'alexandria', 'alex']],
  ['الاسماعيليه', ['الاسماعيليه', 'اسماعيليه', 'ismailia', 'ismailiya']],
  ['الاقصر', ['الاقصر', 'اقصر', 'luxor']],
  ['البحر الاحمر', ['البحر الاحمر', 'بحر احمر', 'red sea', 'hurghada', 'الغردقه']],
  ['البحيره', ['البحيره', 'بحيره', 'beheira', 'behira', 'el beheira']],
  ['الجيزه', ['الجيزه', 'جيزه', 'giza']],
  ['الشرقيه', ['الشرقيه', 'شرقيه', 'sharqia', 'sharkia', 'al sharqia']],
  ['الفيوم', ['الفيوم', 'فيوم', 'fayoum', 'fayum', 'faiyum']],
  ['القاهره', ['القاهره', 'قاهره', 'cairo']],
  ['المنيا', ['المنيا', 'منيا', 'minya', 'menia', 'el minya']],
  ['بني سويف', ['بني سويف', 'بنى سويف', 'beni suef', 'bani suef']],
  ['بورسعيد', ['بورسعيد', 'بور سعيد', 'port said', 'portsaid']],
  ['جنوب سيناء', ['جنوب سيناء', 'جنوب سينا', 'south sinai']],
  ['شمال سيناء', ['شمال سيناء', 'شمال سينا', 'north sinai']],
  ['سوهاج', ['سوهاج', 'sohag', 'suhag']],
  ['قنا', ['قنا', 'qena', 'kena']],
  ['كفر الشيخ', ['كفر الشيخ', 'كفرالشيخ', 'kafr el sheikh', 'kafr alsheikh', 'kafr elsheikh', 'kafrelsheikh']],
  ['مرسي مطروح', ['مرسي مطروح', 'مطروح', 'matrouh', 'marsa matrouh', 'matruh']],
  // Other Egyptian governorates so cross-governorate false matches are prevented cleanly
  ['الدقهليه', ['الدقهليه', 'دقهليه', 'dakahlia', 'mansoura', 'المنصوره']],
  ['الغربيه', ['الغربيه', 'غربيه', 'gharbia', 'tanta', 'طنطا']],
  ['المنوفيه', ['المنوفيه', 'منوفيه', 'menoufia', 'monufia']],
  ['القليوبيه', ['القليوبيه', 'قليوبيه', 'qalyubia', 'banha', 'بنها']],
  ['اسيوط', ['اسيوط', 'assuit', 'asyut']],
  ['اسوان', ['اسوان', 'aswan']],
  ['دمياط', ['دمياط', 'damietta']],
  ['السويس', ['السويس', 'سويس', 'suez']],
  ['الوادي الجديد', ['الوادي الجديد', 'وادي جديد', 'new valley']],
];

export function resolveCanonicalGovernorate(rawValue?: string | null): string {
  const norm = normalizeArabicGeoText(rawValue);
  if (!norm) return '';
  for (const [canonical, aliases] of GOVERNORATE_CANONICAL_ENTRIES) {
    for (const alias of aliases) {
      if (norm === alias || containsWholePhrase(norm, alias)) {
        return canonical;
      }
    }
  }
  return norm;
}

export function extractCanonicalGovernorateFromText(rawValue?: string | null): string {
  const norm = normalizeArabicGeoText(rawValue);
  if (!norm) return '';
  for (const [canonical, aliases] of GOVERNORATE_CANONICAL_ENTRIES) {
    for (const alias of aliases) {
      if (norm === alias || containsWholePhrase(norm, alias)) {
        return canonical;
      }
    }
  }
  return '';
}

function containsWholePhrase(normalizedHaystack: string, normalizedNeedle: string): boolean {
  if (!normalizedHaystack || !normalizedNeedle) return false;
  if (normalizedHaystack === normalizedNeedle) return true;
  return ` ${normalizedHaystack} `.includes(` ${normalizedNeedle} `);
}

const AMBIGUOUS_GENERIC_TERMS = new Set([
  'الظهير الصحراوي',
  'الصحراوي الغربي',
  'الظهير الصحراوي الغربي',
  'المدينه الصناعيه',
  'المنطقه الصناعيه',
  'الامتداد الجنوبي',
  'القريه الذكيه',
  'تعاون',
  'قابل',
  'الروضه',
  'المنشيه',
  'المنشيه الجديده',
  'المساكين',
  'النجارين',
  'المناطق الساحليه',
  'قرى البنجر',
  'قري البنجر',
  'قرى الخريجين',
  'قري الخريجين',
  'الخريجين',
  'الساحل البحري',
  'الساحل القبلي',
  'الساحل الشمالي',
  'شركه الكهرباء',
]);

const SPLIT_STOP_TOKENS = new Set([
  'بحري',
  'قبلي',
  'بحرى',
  'قبلى',
  'البحريه',
  'القبليه',
  'الشرقيه',
  'الغربيه',
  'الجديده',
  'القديمه',
  'المناطق',
  'الساحليه',
  'الظهير',
  'الصحراوي',
  'الجنوبي',
  'الشمالي',
]);

function isGenericVillageNumber(normTerm: string): boolean {
  return /^قريه\s+\d+(?:\s+خريجين)?$/.test(normTerm) || /^محطه\s+\d+$/.test(normTerm);
}

function buildAreaSearchPhrases(item: BostaOutOfCoverageArea): {
  specificPhrases: string[];
  centerBoundPhrases: string[];
  normalizedCenter: string;
  normalizedArea: string;
  isWholeCenterItem: boolean;
} {
  const normCenter = normalizeArabicGeoText(item.center);
  const rawAreaClean = (item.area || '').replace(/[—–-]/g, '').trim();
  const normArea = normalizeArabicGeoText(rawAreaClean);
  const isWholeCenterItem = !normArea;

  const specificPhrases = new Set<string>();
  const centerBoundPhrases = new Set<string>();

  if (isWholeCenterItem) {
    // Whole center / highway
    if (normCenter === 'براني' || normCenter === 'سيدي براني') {
      specificPhrases.add('سيدي براني');
      centerBoundPhrases.add('براني');
    } else if (normCenter === 'الحمام') {
      // "الحمام" is only matched safely in city field or with Matrouh governorate context
      centerBoundPhrases.add('الحمام');
    } else if (normCenter.startsWith('طريق ')) {
      specificPhrases.add(normCenter);
      const beforeParen = normalizeArabicGeoText(item.center.replace(/\(.*?\)/g, ''));
      if (beforeParen.length >= 8) specificPhrases.add(beforeParen);
    } else if (normCenter) {
      specificPhrases.add(normCenter);
    }
  } else {
    // Special guard: Helwan industrial southern zone under El-Tebbin — never match plain "حلوان"
    if (item.id === 'bosta_ooc_52' || (normCenter === 'التبين' && normArea.includes('حلوان'))) {
      specificPhrases.add('حلوان المناطق الصناعيه الجنوبيه');
      specificPhrases.add('التبين المناطق الصناعيه');
      centerBoundPhrases.add('المناطق الصناعيه الجنوبيه');
    } else {
      const areaWithoutParens = normalizeArabicGeoText(item.area.replace(/\(.*?\)/g, ''));
      const candidates = [normArea];
      if (areaWithoutParens && areaWithoutParens !== normArea) {
        candidates.push(areaWithoutParens);
      }

      // Split compound "X و Y" sub-locations when meaningful
      if (areaWithoutParens.includes(' و')) {
        const parts = areaWithoutParens.split(/\s+و(?=[ا-ي])/g).map((p) => p.trim());
        if (parts.length === 2 && parts[0].length >= 4 && parts[1].length >= 4) {
          parts.forEach((p) => {
            if (!SPLIT_STOP_TOKENS.has(p) && !AMBIGUOUS_GENERIC_TERMS.has(p)) {
              candidates.push(p);
            }
          });
        }
      }

      for (const phrase of candidates) {
        if (!phrase || phrase.length < 3) continue;
        if (AMBIGUOUS_GENERIC_TERMS.has(phrase) || isGenericVillageNumber(phrase) || phrase.length <= 4) {
          centerBoundPhrases.add(phrase);
        } else {
          specificPhrases.add(phrase);
        }
      }
    }
  }

  return {
    specificPhrases: Array.from(specificPhrases),
    centerBoundPhrases: Array.from(centerBoundPhrases),
    normalizedCenter: normCenter,
    normalizedArea: normArea,
    isWholeCenterItem,
  };
}

export function mergeBostaCoverageAreas(bostaConfig?: Partial<BostaConfig> | null): BostaCoverageAreaItem[] {
  const coveredSet = new Set(
    Array.isArray(bostaConfig?.coveredDefaultAreaIds) ? bostaConfig.coveredDefaultAreaIds : []
  );
  const customList = Array.isArray(bostaConfig?.customOutOfCoverageAreas)
    ? bostaConfig.customOutOfCoverageAreas
    : [];

  const mergedDefaults: BostaCoverageAreaItem[] = DEFAULT_BOSTA_OUT_OF_COVERAGE_AREAS.map((item) => ({
    ...item,
    source: 'default',
    isCovered: coveredSet.has(item.id),
  }));

  const mergedCustom: BostaCoverageAreaItem[] = customList.map((item, idx) => ({
    id: item.id || `bosta_custom_${idx + 1}`,
    governorate: item.governorate || '',
    center: item.center || '',
    area: item.area || '—',
    fullName: item.fullName || (item.area && item.area !== '—' ? `${item.center} - ${item.area}` : item.center),
    category: item.category || BOSTA_CATEGORY_ADMIN,
    source: 'custom',
    isCovered: coveredSet.has(item.id),
  }));

  return [...mergedCustom, ...mergedDefaults];
}

interface CompiledOutOfCoverageEntry {
  item: BostaCoverageAreaItem;
  itemGov: string;
  specificPhrases: string[];
  centerBoundPhrases: string[];
  normalizedCenter: string;
  isWholeCenterItem: boolean;
}

function compileCoverageEntry(item: BostaCoverageAreaItem): CompiledOutOfCoverageEntry {
  const itemGov = resolveCanonicalGovernorate(item.governorate);
  const {
    specificPhrases,
    centerBoundPhrases,
    normalizedCenter,
    isWholeCenterItem,
  } = buildAreaSearchPhrases(item);
  return {
    item,
    itemGov,
    specificPhrases,
    centerBoundPhrases,
    normalizedCenter,
    isWholeCenterItem,
  };
}

let _cachedBostaCoverageMatcherKey = '';
let _cachedBostaCoverageMatcher: {
  match: (input: {
    governorate?: string | null;
    city?: string | null;
    shippingArea?: string | null;
    customerAddress?: string | null;
  }) => BostaCoverageMatchResult[];
  hasMatch: (input: {
    governorate?: string | null;
    city?: string | null;
    shippingArea?: string | null;
    customerAddress?: string | null;
  }) => boolean;
} | null = null;

export function createBostaOutOfCoverageMatcher(bostaConfig?: Partial<BostaConfig> | null) {
  const coveredKey = Array.isArray(bostaConfig?.coveredDefaultAreaIds)
    ? bostaConfig!.coveredDefaultAreaIds!.join(',')
    : '';
  const customKey = Array.isArray(bostaConfig?.customOutOfCoverageAreas)
    ? bostaConfig!.customOutOfCoverageAreas!
        .map((x) => `${x.id}|${x.governorate}|${x.center}|${x.area}`)
        .join(';')
    : '';
  const cacheKey = `${coveredKey}::${customKey}`;
  if (_cachedBostaCoverageMatcher && _cachedBostaCoverageMatcherKey === cacheKey) {
    return _cachedBostaCoverageMatcher;
  }

  const allOutItems = mergeBostaCoverageAreas(bostaConfig).filter((item) => !item.isCovered);
  const byGov = new Map<string, CompiledOutOfCoverageEntry[]>();
  const globalEntries: CompiledOutOfCoverageEntry[] = [];

  for (const item of allOutItems) {
    const entry = compileCoverageEntry(item);
    if (entry.itemGov) {
      const bucket = byGov.get(entry.itemGov);
      if (bucket) bucket.push(entry);
      else byGov.set(entry.itemGov, [entry]);
    } else {
      globalEntries.push(entry);
    }
  }

  const allCompiledEntries: CompiledOutOfCoverageEntry[] = Array.from(byGov.values()).flat().concat(globalEntries);

  const scoreEntry = (
    entry: CompiledOutOfCoverageEntry,
    normGov: string,
    normCity: string,
    normAddr: string,
    combinedLocationText: string
  ): BostaCoverageMatchResult | null => {
    const hasCenterInText = Boolean(
      entry.normalizedCenter && containsWholePhrase(combinedLocationText, entry.normalizedCenter)
    );
    const hasExactGov = Boolean(normGov && entry.itemGov && normGov === entry.itemGov);
    let bestScore = 0;
    let bestMatchedIn: 'city' | 'address' | 'governorate_city' = 'address';
    let bestTerm = '';

    for (const phrase of entry.specificPhrases) {
      const inCity = containsWholePhrase(normCity, phrase);
      const inAddr = containsWholePhrase(normAddr, phrase);
      if (!inCity && !inAddr) continue;

      let score = 60 + Math.min(phrase.length, 25);
      if (hasExactGov) score += 20;
      if (hasCenterInText) score += 25;
      if (inCity) score += 15;

      if (score > bestScore) {
        bestScore = score;
        bestMatchedIn = inCity ? (hasExactGov ? 'governorate_city' : 'city') : 'address';
        bestTerm = phrase;
      }
    }

    for (const phrase of entry.centerBoundPhrases) {
      const inCity = containsWholePhrase(normCity, phrase);
      const inAddr = containsWholePhrase(normAddr, phrase);
      if (!inCity && !inAddr) continue;

      const safeContext = entry.isWholeCenterItem
        ? (inCity && (hasExactGov || !normGov)) || (hasExactGov && inAddr)
        : hasCenterInText || (inCity && hasExactGov && !isGenericVillageNumber(phrase));

      if (!safeContext) continue;

      let score = 50 + Math.min(phrase.length, 20);
      if (hasExactGov) score += 20;
      if (hasCenterInText) score += 25;
      if (inCity) score += 15;

      if (score > bestScore) {
        bestScore = score;
        bestMatchedIn = inCity ? (hasExactGov ? 'governorate_city' : 'city') : 'address';
        bestTerm = phrase;
      }
    }

    if (bestScore <= 0) return null;
    return {
      item: entry.item,
      matchedIn: bestMatchedIn,
      matchedTerm: bestTerm,
      score: bestScore,
    };
  };

  const getCandidateEntries = (normGov: string): CompiledOutOfCoverageEntry[] => {
    if (!normGov) return allCompiledEntries;
    const govBucket = byGov.get(normGov);
    if (!govBucket) return globalEntries;
    return globalEntries.length > 0 ? [...govBucket, ...globalEntries] : govBucket;
  };

  const match = (input: {
    governorate?: string | null;
    city?: string | null;
    shippingArea?: string | null;
    customerAddress?: string | null;
  }): BostaCoverageMatchResult[] => {
    const rawGov = input.governorate || input.shippingArea || '';
    const normGov = resolveCanonicalGovernorate(rawGov) || extractCanonicalGovernorateFromText(input.customerAddress);
    const normCity = normalizeArabicGeoText(input.city);
    const normAddr = normalizeArabicGeoText(input.customerAddress);
    const combinedLocationText = [normCity, normAddr].filter(Boolean).join(' ');
    if (!combinedLocationText && !normGov) return [];

    const results: BostaCoverageMatchResult[] = [];
    for (const entry of getCandidateEntries(normGov)) {
      const res = scoreEntry(entry, normGov, normCity, normAddr, combinedLocationText);
      if (res) results.push(res);
    }
    return results.sort((a, b) => b.score - a.score);
  };

  const hasMatch = (input: {
    governorate?: string | null;
    city?: string | null;
    shippingArea?: string | null;
    customerAddress?: string | null;
  }): boolean => {
    const rawGov = input.governorate || input.shippingArea || '';
    const normGov = resolveCanonicalGovernorate(rawGov) || extractCanonicalGovernorateFromText(input.customerAddress);
    const normCity = normalizeArabicGeoText(input.city);
    const normAddr = normalizeArabicGeoText(input.customerAddress);
    const combinedLocationText = [normCity, normAddr].filter(Boolean).join(' ');
    if (!combinedLocationText && !normGov) return false;

    for (const entry of getCandidateEntries(normGov)) {
      if (scoreEntry(entry, normGov, normCity, normAddr, combinedLocationText)) {
        return true;
      }
    }
    return false;
  };

  const matcher = { match, hasMatch };
  _cachedBostaCoverageMatcherKey = cacheKey;
  _cachedBostaCoverageMatcher = matcher;
  return matcher;
}

export function findBostaOutOfCoverageMatches(
  input: {
    governorate?: string | null;
    city?: string | null;
    shippingArea?: string | null;
    customerAddress?: string | null;
  },
  bostaConfig?: Partial<BostaConfig> | null
): BostaCoverageMatchResult[] {
  return createBostaOutOfCoverageMatcher(bostaConfig).match(input);
}

export interface LiveBostaUnavailableMatch {
  districtId: string;
  governorate: string;
  zone: string;
  district: string;
  matchedIn: 'city' | 'address';
}

export function findLiveBostaUnavailableDistrictMatches(
  input: {
    governorate?: string | null;
    city?: string | null;
    shippingArea?: string | null;
    customerAddress?: string | null;
  },
  unavailableDistricts: Array<{
    _id?: string;
    districtId?: string;
    cityNameAr?: string;
    cityOtherName?: string;
    cityName?: string;
    zoneNameAr?: string;
    zoneOtherName?: string;
    zoneName?: string;
    districtNameAr?: string;
    districtOtherName?: string;
    districtName?: string;
    dropOffAvailability?: boolean;
  }>
): LiveBostaUnavailableMatch[] {
  if (!Array.isArray(unavailableDistricts) || unavailableDistricts.length === 0) return [];
  const rawGov = input.governorate || input.shippingArea || '';
  const normGov =
    resolveCanonicalGovernorate(rawGov) || extractCanonicalGovernorateFromText(input.customerAddress);
  const normCity = normalizeArabicGeoText(input.city);
  const normAddr = normalizeArabicGeoText(input.customerAddress);
  if (!normCity && !normAddr) return [];

  const combinedText = [normCity, normAddr].filter(Boolean).join(' ');
  const seen = new Set<string>();
  const results: LiveBostaUnavailableMatch[] = [];

  for (const d of unavailableDistricts) {
    if (d.dropOffAvailability !== false) continue;
    const distLabel = String(d.districtNameAr || d.districtOtherName || d.districtName || '').trim();
    const zoneLabel = String(d.zoneNameAr || d.zoneOtherName || d.zoneName || '').trim();
    const govLabel = String(d.cityNameAr || d.cityOtherName || d.cityName || '').trim();
    const distGov = resolveCanonicalGovernorate(govLabel);

    // Require matching governorate if a governorate is known (prevents cross-governorate false alerts)
    if (normGov && distGov && normGov !== distGov) continue;

    const normDist = normalizeArabicGeoText(distLabel);
    const normZone = normalizeArabicGeoText(zoneLabel);
    if (!normDist || normDist.length < 4) continue;

    const isAmbiguous =
      AMBIGUOUS_GENERIC_TERMS.has(normDist) ||
      isGenericVillageNumber(normDist) ||
      normDist.length <= 4;

    const inCity = containsWholePhrase(normCity, normDist);
    const inAddr = containsWholePhrase(normAddr, normDist);
    if (!inCity && !inAddr) continue;

    // For short/generic names, require zone or exact governorate context
    if (isAmbiguous) {
      const hasZone = Boolean(normZone && containsWholePhrase(combinedText, normZone));
      if (!hasZone && !(inCity && normGov && distGov && normGov === distGov)) continue;
    }

    const id = String(d.districtId || d._id || `${distGov}_${normDist}`);
    if (seen.has(id)) continue;
    seen.add(id);

    results.push({
      districtId: id,
      governorate: govLabel,
      zone: zoneLabel,
      district: distLabel,
      matchedIn: inCity ? 'city' : 'address',
    });

    if (results.length >= 4) break;
  }

  return results;
}

export function isBostaCarrierName(carrierName?: string | null): boolean {
  if (!carrierName) return false;
  const c = carrierName.toLowerCase().trim();
  return c.includes('bosta') || c.includes('بوسطة') || c.includes('بوسطه');
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseBostaCoverageCsv(csvText: string): Array<Omit<BostaOutOfCoverageArea, 'id' | 'source'>> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const rows: Array<Omit<BostaOutOfCoverageArea, 'id' | 'source'>> = [];
  lines.forEach((line, index) => {
    const cols = parseCsvLine(line);
    if (cols.length < 2) return;
    // Skip header row
    if (index === 0 && (cols[0] === 'م' || cols.some((c) => c.includes('المحافظة')))) {
      return;
    }

    // Support both 7-column official sheet format AND 3/4-column compact format
    let governorate = '';
    let center = '';
    let area = '—';
    let fullName = '';
    let category = BOSTA_CATEGORY_ADMIN;

    if (cols.length >= 6) {
      governorate = cols[1] || '';
      center = cols[2] || '';
      area = cols[3] || '—';
      fullName = cols[4] || (area && area !== '—' ? `${center} - ${area}` : center);
      category = cols[5] || BOSTA_CATEGORY_ADMIN;
    } else if (cols.length >= 3) {
      governorate = cols[0] || '';
      center = cols[1] || '';
      area = cols[2] || '—';
      fullName = area && area !== '—' ? `${center} - ${area}` : center;
      category = cols[3] || BOSTA_CATEGORY_ADMIN;
    } else {
      governorate = cols[0] || '';
      center = cols[1] || '';
      fullName = center;
    }

    if (!governorate.trim() || !center.trim()) return;
    rows.push({
      governorate: governorate.trim(),
      center: center.trim(),
      area: area.trim() || '—',
      fullName: fullName.trim() || center.trim(),
      category: category.trim() || BOSTA_CATEGORY_ADMIN,
    });
  });

  return rows;
}
