// Authoring data for private server-side delivery. Return the selected document
// through the role-checked download route; answers belong only in teacher copies.
export type StudyPilotSheet = {
  id: string;
  title: string;
  grade: string;
  subject: string;
  chapter: string;
  skill: string;
  level: string;
  language: string;
  questions: string[];
  answers: string[];
};

type Prompt = [question: string, answer: string];
type Edition = [title: string, prompts: Prompt[]];
type Skill = {
  id: string;
  skill: string;
  editions: [Edition, Edition, Edition];
};
type Course = Pick<StudyPilotSheet, "grade" | "subject" | "chapter" | "language"> & { skills: Skill[] };

const courses: Course[] = [
  {
    grade: "Grade 3", subject: "Mathematics", chapter: "Equivalent fractions", language: "en",
    skills: [
      {
        id: "math3-fraction-models", skill: "Use equal parts to show equivalent fractions",
        editions: [
          ["Fold and shade", [
            ["Draw a rectangle. Split it into two equal parts. Shade one and write its fraction.", "1/2. The two parts must have equal area."],
            ["Draw a matching rectangle in four equal parts. Shade as much as in your first rectangle.", "Shade 2 of 4 equal parts."],
            ["A strip has six equal boxes. Shade half the strip. How many boxes did you shade?", "3 boxes."],
            ["A strip has eight equal boxes. Shade two groups of two boxes. What fraction is shaded?", "4/8, equal to 1/2."],
            ["Write two different fractions for half a strip. Use your drawings to show why they match.", "Examples include 1/2, 2/4, 3/6 and 4/8. The shaded lengths match on equal strips."],
          ]],
          ["Build matching strips", [
            ["Draw two equal strips. Show 1/3 on one and the same amount in sixths on the other.", "Shade 1 of 3 and 2 of 6 equal parts."],
            ["Draw a strip split into eight equal parts. Shade 3/4 of it and label it in eighths.", "Shade 6 parts and label them 6/8."],
            ["Six of twelve equal squares are shaded. Draw the same amount using just four equal parts.", "Shade 2 of 4 equal parts."],
            ["A strip shows 2/3. Draw one line through each third to create equal sixths. How many sixths are shaded?", "4 sixths."],
            ["Draw equal-sized rectangles showing 3/6 and 2/4. Write one sentence comparing them.", "Both show half of the same-sized whole."],
          ]],
          ["Check the picture", [
            ["One pupil shades 2 of 4 unequal pieces. Can we tell that half the area is shaded? Explain.", "No. Counting pieces gives fourths only when the four pieces have equal area."],
            ["Rafi shades half a large page and half a small page. Are the fractions equal? Are the shaded areas equal?", "Both fractions are 1/2. The half of the larger page has more area."],
            ["Draw 2/3 and 3/4 on equal strips. Which has more shading? Explain using twelfths.", "3/4 has more shading: 9/12 is more than 8/12."],
            ["Two equal-sized squares show 1/2. Split one into a pair of triangles and the other into rectangles.", "One diagonal gives two equal triangles. A line through the centre parallel to a side gives two equal rectangles. Shade one part in each."],
            ["Use a drawing to convince a friend that 2/8 and 1/4 cover the same area.", "Example: Divide a rectangle into four equal columns, then halve each column. One column covers two of the eight smaller parts."],
          ]],
        ],
      },
      {
        id: "math3-fraction-line", skill: "Locate equivalent fractions on a number line",
        editions: [
          ["The same point on a line", [
            ["Draw a line from 0 to 1. Mark the point halfway between them. Label it as a fraction.", "1/2."],
            ["Draw a line from 0 to 1 with four equal jumps. Label the point after the second jump.", "2/4."],
            ["On a line with six equal jumps from 0 to 1, how many jumps take you halfway?", "3 jumps."],
            ["A point is at four eighths. Is it at the start, middle or end of the line from 0 to 1?", "Middle. 4/8 = 1/2."],
            ["Write three labels for the middle of a line from 0 to 1.", "Examples: 1/2, 2/4 and 3/6."],
          ]],
          ["Label equivalent points", [
            ["Mark 1/3 on a number line. Divide each third into two equal jumps. Relabel the point.", "2/6."],
            ["Draw a line from 0 to 1 with eight equal jumps. Label the sixth point after 0 using fourths.", "3/4."],
            ["A point is at 4/6 of the way from 0 to 1. Write its label in thirds.", "2/3."],
            ["Put 1/4, 2/4 and 3/4 on a line. Add an eighths label to each point.", "2/8, 4/8 and 6/8, respectively."],
            ["On a line from 0 to 1 split into six equal jumps, which point has the label 3/3?", "The endpoint 1, after 6 jumps. It is also 6/6."],
          ]],
          ["Find and explain a position", [
            ["A pupil labels the second tick including 0 as 2/4 on a four-jump line from 0 to 1. Correct the label.", "The second tick including 0 is 1/4. Count the jumps from 0."],
            ["Place 2/3 on a line with twelve equal jumps from 0 to 1. Explain how you found it.", "Count 8 jumps. Each third is 4 jumps, so 2/3 = 8/12."],
            ["Two points are 3/6 and 5/8. Which is farther from 0? Explain without measuring.", "5/8. 3/6 = 1/2 = 4/8, so 5/8 is one eighth farther."],
            ["A line has six equal jumps from 0 to 1. Is 1/4 on a marked point? Explain.", "No. Halfway between 1/6 and 2/6 is 1/4."],
            ["Invent two fractions that meet at the same point between 1/2 and 1. Mark the point on a line.", "Example: 3/4 and 6/8 meet at the same point between 1/2 and 1."],
          ]],
        ],
      },
      {
        id: "math3-fraction-numbers", skill: "Find missing numbers in equivalent fractions",
        editions: [
          ["Double the parts", [
            ["Split each half into two equal pieces. Complete 1/2 = __/4.", "2/4."],
            ["Each third becomes two equal sixths. Complete 2/3 = __/6.", "4/6."],
            ["Double both numbers in 1/4 to make a matching fraction.", "2/8."],
            ["Complete 3/4 = __/8. Draw a strip to check.", "6/8."],
            ["Choose the fraction equal to 1/3: 2/3, 2/6 or 3/6. Show how you know.", "2/6. Each third can be split into two sixths."],
          ]],
          ["Fill the missing number", [
            ["Complete 1/2 = __/10.", "5."],
            ["Complete 3/5 = 6/__.", "10."],
            ["Complete __/4 = 9/12.", "3."],
            ["Write 2/3 as twelfths.", "8/12."],
            ["Write two different fractions equal to 2/4. Use denominators other than 4.", "Examples: 1/2, 3/6 and 4/8."],
          ]],
          ["Prove the match", [
            ["A pupil says 1/3 = 2/4 because both numbers grew by one. Use sixths or a drawing to check.", "False. 1/3 = 2/6 while 2/4 = 3/6."],
            ["A ribbon is divided into 12 equal parts. How many parts match 3/4 of the ribbon? Explain.", "9 parts. Each fourth contains 3 of the 12 parts."],
            ["Find a fraction equal to 2/3 whose numerator and denominator add to 15.", "6/9. Three groups of 2 and three groups of 3 add to 15."],
            ["Write three different fractions equal to 1/4, in order of increasing denominator.", "Example: 2/8, 3/12 and 4/16."],
            ["Ali ate 4/6 of one roti. Mariam ate 6/9 of another. What fact about the rotis would make the amounts eaten equal?", "The whole rotis must be the same size. Both fractions equal 2/3."],
          ]],
        ],
      },
    ],
  },
  {
    grade: "Grade 3", subject: "English", chapter: "Describing words", language: "en",
    skills: [
      {
        id: "english3-find-adjectives", skill: "Find adjectives and the nouns they describe",
        editions: [
          ["Spot the describing word", [
            ["Read “The blue kite rose.” Copy the word that describes the kite.", "blue"],
            ["Read “A small frog jumped.” What size is the frog?", "small"],
            ["Which word describes texture in “I found a smooth stone”?", "smooth"],
            ["Read “The tall tree swayed.” Which thing is tall?", "tree"],
            ["Find the describing word and its noun in “A quiet child reads.”", "quiet describes child."],
          ]],
          ["Pair the adjective and noun", [
            ["In “A narrow path wound uphill,” write the adjective and the noun it describes.", "narrow → path"],
            ["In “The thirsty goat found water,” which word tells us about the goat?", "thirsty"],
            ["In “A yellow scarf covered the cracked pot,” match each adjective with its noun.", "yellow → scarf; cracked → pot"],
            ["In “The flag was bright,” which word describes the flag?", "bright"],
            ["Write a sentence in which an adjective describes a basket. Underline only the adjective.", "Example: The heavy basket fell. Underline heavy."],
          ]],
          ["Find the word that does the describing", [
            ["In “The neat writer folded the letter neatly,” which word describes the writer?", "neat. Neatly tells how the letter was folded."],
            ["Read “The clay was soft before it dried.” Identify the adjective and its noun.", "soft describes clay."],
            ["In “Shy rabbits hid below the rough bench,” list both adjective-noun pairs.", "shy → rabbits; rough → bench"],
            ["Write two sentences about a flag. Put a colour before the noun in one and after “was” in the other.", "Example: A green flag waved. The flag was green."],
            ["Add two adjectives to “The bird rested on the branch.” Show which noun each word describes.", "Example: The tired bird rested on the thin branch. Tired describes bird; thin describes branch."],
          ]],
        ],
      },
      {
        id: "english3-precise-adjectives", skill: "Choose a precise adjective from clues",
        editions: [
          ["Choose from the clues", [
            ["A kitten fits inside a teacup. Choose tiny or enormous to describe it.", "tiny"],
            ["A towel has just soaked up water. Choose dry or damp.", "damp"],
            ["A leaf makes a cracking sound when bent. Choose crisp or sticky.", "crisp"],
            ["You can feel little bumps on bark. Choose rough or glossy to describe the feel.", "rough"],
            ["A lamp gives just enough light to see a chair. Choose dim or dazzling.", "dim"],
          ]],
          ["Say exactly what you mean", [
            ["Replace nice in “The nice blanket kept my hands warm” with a word about touch.", "Example: soft, thick or fluffy."],
            ["A glass lets you see straight through it. Choose cloudy, clear or striped.", "clear"],
            ["In a race, a runner stops for a breath. Choose a word that tells how the runner feels.", "Example: breathless or tired."],
            ["A bag holds a brick. Replace good in “I lifted the good bag” with a word about weight.", "heavy"],
            ["Choose a different adjective for each sound: a whisper and a drumbeat at a parade.", "Example: a faint whisper and a booming drumbeat."],
          ]],
          ["Defend your word choice", [
            ["A sunlit metal tray sends light into your eyes. Choose shiny or smooth. Explain which clue helped you.", "Shiny. Reflected light is the clue; smooth describes texture."],
            ["Write two adjectives for a mango. Use one for its colour and another for its taste.", "Example: golden and sweet. Accept sensible colours and tastes."],
            ["A child tries a door three times and smiles when it opens. Choose a precise adjective for the child and explain.", "Example: determined, because the child kept trying."],
            ["Describe a road after rain. Write one adjective for what you see and one for what your shoes feel.", "Example: puddled and slippery. Accept alternatives supported by the senses."],
            ["Replace nice in “It was a nice morning” twice. Make one morning suitable for a picnic and the other suitable for flying a kite.", "Example: sunny for a picnic and breezy for flying a kite."],
          ]],
        ],
      },
      {
        id: "english3-descriptive-sentences", skill: "Write clear sentences with adjectives",
        editions: [
          ["Grow a sentence", [
            ["Use red to describe a cap in one complete sentence.", "Example: My red cap fell."],
            ["Add a size word to “A box sat by the door.”", "Example: A small box sat by the door."],
            ["Finish “The soup was ___.” Use a word about temperature.", "Example: The soup was warm."],
            ["Use quiet to describe a room. Begin with a capital letter.", "Example: The quiet room had two chairs."],
            ["Rewrite “I saw a __ bird” as a full sentence. Add a colour and the end mark.", "Example: I saw a brown bird."],
          ]],
          ["Make each sentence clearer", [
            ["Write a sentence about a tree. Describe the trunk and use a verb to say what happened.", "Example: The thick trunk bent in the wind."],
            ["Rewrite “The bag held a scarf.” Give the bag and the scarf different adjectives.", "Example: The torn bag held a purple scarf."],
            ["Describe a bell using the pattern “The bell was ___.” Add when you heard it.", "Example: The bell was loud at lunch."],
            ["Write one sentence using a colour and a shape to describe a button.", "Example: A round blue button rolled away."],
            ["Describe your pencil case with an adjective that a friend could check by touch.", "Example: My pencil case has a rough cover."],
          ]],
          ["Write for a reader", [
            ["A friend lost a lunch box. Write a sentence with two visible details that could help find it.", "Example: Find the square green lunch box near the gate."],
            ["Write one sentence about a garden before a shower and one after it. Change the describing words.", "Example: The dusty leaves hung low. The wet leaves shone afterwards."],
            ["Change “A nice dog sat by a nice wall.” Give each noun a more useful adjective.", "Example: A sleepy dog sat by a crooked wall."],
            ["Write a sentence about an object in your classroom without naming it. Give two adjective clues.", "Example: It is long and wooden and has a sharp point. Accept clues for another identifiable object."],
            ["Use one adjective to describe a character in a sentence. Add a second sentence showing why it fits.", "Example: Ina was helpful. She carried the books for her friend."],
          ]],
        ],
      },
    ],
  },
  {
    grade: "Grade 4", subject: "Science", chapter: "States of matter", language: "en",
    skills: [
      {
        id: "science4-state-properties", skill: "Classify solids, liquids and gases by their properties",
        editions: [
          ["Sort by state", [
            ["At room temperature, sort a metal spoon, milk and air into the three states of matter.", "Spoon: solid. Milk: liquid. Air: gas."],
            ["A pebble moves from a round dish to a square dish. What happens to its shape?", "Its own shape stays the same."],
            ["Water is poured from a tall cup into a shallow bowl without a spill. What changes?", "Its shape and depth change to fit the bowl. The amount of water stays the same."],
            ["Which fills its closed container throughout: a small stone, a little oil or air?", "Air spreads through the available space."],
            ["Name a different solid and a different liquid found in a kitchen. Give one clue for each.", "Example: A plate keeps its shape. Juice flows and takes the shape of its container."],
          ]],
          ["Describe the evidence", [
            ["Two cups contain the same amount of juice. One is wide and one is narrow. Why might the juice levels differ?", "Juice takes the shape of its container, so the same volume can reach different heights."],
            ["A balloon gets larger when air enters. What does this tell you about air?", "Air takes up space inside the balloon."],
            ["A block of clay changes shape when squeezed. Give one reason it is still a solid.", "It keeps its new shape after the force is removed."],
            ["Water in a sealed bottle stays at the bottom when the bottle stands upright. What fills the space above it?", "Gas, mainly air, occupies the remaining space."],
            ["Compare oil and a coin after each goes into a dish. Write one difference in their behaviour.", "Oil spreads and takes the dish's shape. The coin keeps its own shape."],
          ]],
          ["Test the classification", [
            ["Rice pours from a bag. Explain why each dry grain is classified as a solid.", "Each grain keeps its shape; separate grains move past each other as they pour."],
            ["Someone says that anything invisible must be a gas. Give a reason this rule is unreliable.", "Visibility is not a test of state. Clear glass is solid and clear water is liquid; both can be hard to see."],
            ["A sealed syringe of air is pressed gently with its tip blocked. The plunger moves a little. Which property of a gas does this show?", "A gas can be compressed into a smaller volume."],
            ["You have a rigid block and a cup of water. Describe one observation that distinguishes them without touching either material.", "Tilt their containers slightly. Water flows and changes its shape; the block keeps its shape, even if it slides."],
            ["Write a two-clue riddle for a liquid. Give the answer underneath.", "Example: I flow and keep the same volume when poured into another cup. Answer: water. Accept another suitable liquid."],
          ]],
        ],
      },
      {
        id: "science4-melting-freezing", skill: "Explain melting and freezing",
        editions: [
          ["When water changes state", [
            ["An ice cube becomes a puddle. Write the name of this change.", "Melting."],
            ["Liquid water becomes ice. Write the name of this change.", "Freezing."],
            ["Complete the sentence: When ice melts, solid water becomes __ water.", "liquid"],
            ["Which usually happens to liquid water in a working freezer over several hours?", "It loses heat and freezes into ice."],
            ["Draw two arrows between the words ice and liquid water. Label each arrow.", "Ice to liquid water: melting. Liquid water to ice: freezing."],
          ]],
          ["Follow a change of state", [
            ["An ice cube is left in a warm room. Where does the energy for melting come from?", "Heat transfers from the warmer surroundings to the ice."],
            ["Describe the state and shape of water just before and after it freezes in an ice tray.", "Before, the liquid takes the tray's shape. After, the solid holds the shape of the mould when removed."],
            ["Two equal ice cubes sit on identical plates. One plate is in a warmer room. Predict which cube melts first if other conditions match.", "The cube in the warmer room should melt first."],
            ["Ice melts inside a closed container. Does the material become a new substance? Explain.", "It is still water. Only its state changes."],
            ["Write a route from ice to water and back to ice. State when the water gains or loses heat.", "Ice gains heat and melts. Liquid water loses heat and freezes."],
          ]],
          ["Plan a fair melting test", [
            ["You want to compare melting in a warm place and a cool place. Name the one thing you would change.", "The temperature of the surroundings."],
            ["Name two things to keep the same in your test and explain why.", "Example: Use equal-sized cubes and identical plates so any time difference can more fairly be linked to temperature."],
            ["One ice cube took 9 minutes to melt. The other took 16 minutes. Which was faster, and by how many minutes?", "The 9-minute cube melted faster by 7 minutes."],
            ["A friend used a tiny ice chip in the warmer place and a large cube in the cooler place. Why is their result hard to interpret?", "Both temperature and ice size changed, so either could affect the melting time."],
            ["A tray is taken out before all the water freezes. Draw and label the two states that can be present together.", "Label solid ice and liquid water. Accept any drawing that shows both states."],
          ]],
        ],
      },
      {
        id: "science4-water-air", skill: "Distinguish evaporation from condensation",
        editions: [
          ["From puddles to droplets", [
            ["A puddle slowly dries. What change moves water from the puddle into the air?", "Evaporation."],
            ["Water vapour cools and becomes droplets. What is the name of the change?", "Condensation."],
            ["Complete the sequence for evaporation: liquid water → __.", "Water vapour (gas)."],
            ["Complete the sequence for condensation: water vapour → __.", "Liquid water droplets."],
            ["Choose evaporation or condensation for each: a wet cloth dries; tiny drops form on a cool window.", "Wet cloth: evaporation. Cool window: condensation."],
          ]],
          ["Explain what you see", [
            ["A cup is left uncovered for a day. Its water level is lower and there is no spill. Where did some water go?", "Some liquid water evaporated and entered the air as water vapour."],
            ["A dry, cold bottle is placed in humid air. Where do the drops on the outside come from?", "Water vapour in the surrounding air cools and condenses on the bottle."],
            ["A bathroom mirror becomes misty after a warm shower. Is the mist liquid droplets or invisible water vapour?", "The visible mist is made of tiny liquid water droplets."],
            ["Water in a bowl evaporates even though it never boils. Write a sentence explaining the observation.", "Liquid water can evaporate from its surface below boiling temperature."],
            ["A puddle dries and later droplets form on a cool leaf. Name the two changes in order.", "First evaporation, then condensation."],
          ]],
          ["Read the evidence", [
            ["A wide tray and a narrow cup each hold 40 mL of water. In the same room, which will usually lose more water in a day? Why?", "The wide tray usually loses more because it exposes a larger water surface to the air."],
            ["After a day the tray holds 31 mL and the cup holds 37 mL. Calculate how much each lost.", "Tray: 9 mL. Cup: 3 mL."],
            ["A pupil puts the tray in the sun and the narrow cup in the shade. Why does this weaken a comparison of surface area?", "The temperature and possibly other conditions differ as well as the surface area."],
            ["A clear sealed jar contains a little water. Later drops form inside its lid. Describe how water reached the lid.", "Some water evaporated, then water vapour cooled and condensed on the inside of the lid."],
            ["A friend says water only condenses when it freezes. Use a cold glass to explain the difference.", "Liquid drops can form on a cold glass by condensation. Freezing changes liquid water into solid ice."],
          ]],
        ],
      },
    ],
  },
  {
    grade: "Early Primary", subject: "Urdu", chapter: "بنیادی الفاظ", language: "ur",
    skills: [
      {
        id: "urdu-sight-31", skill: "سیٹ ۳۱ کے الفاظ پڑھنا اور لکھنا",
        editions: [
          ["سیٹ ۳۱ ۔ دیکھیں اور لکھیں", [
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ بڑا", "بڑا"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ بری", "بری"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ برا", "برا"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ اچھی", "اچھی"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ اچھا", "اچھا"],
          ]],
          ["سیٹ ۳۱ ۔ لفظ چنیں اور لکھیں", [
            ["درست لفظ چن کر لکھیں۔ ایک ___ درخت ہے۔ (بڑا، بڑی)", "بڑا"],
            ["درست لفظ چن کر لکھیں۔ یہ عادت ___ ہے۔ (بری، برا)", "بری"],
            ["درست لفظ چن کر لکھیں۔ شور کا اثر ___ ہے۔ (بری، برا)", "برا"],
            ["درست لفظ چن کر لکھیں۔ یہ ___ بات ہے۔ (اچھی، اچھا)", "اچھی"],
            ["درست لفظ چن کر لکھیں۔ یہ آم ___ ہے۔ (اچھی، اچھا)", "اچھا"],
          ]],
          ["سیٹ ۳۱ ۔ جملہ بنائیں", [
            ["لفظ بڑا سے ایک جملہ لکھیں۔", "مثال۔ یہ گھر بڑا ہے۔"],
            ["لفظ بری سے ایک جملہ لکھیں۔", "مثال۔ یہ بری عادت ہے۔"],
            ["لفظ برا سے ایک جملہ لکھیں۔", "مثال۔ جھوٹ بولنا برا کام ہے۔"],
            ["لفظ اچھی سے ایک جملہ لکھیں۔", "مثال۔ یہ کتاب اچھی ہے۔"],
            ["لفظ اچھا سے ایک جملہ لکھیں۔", "مثال۔ موسم اچھا ہے۔"],
          ]],
        ],
      },
      {
        id: "urdu-sight-35", skill: "سیٹ ۳۵ میں جگہ اور مقدار کے الفاظ پہچاننا",
        editions: [
          ["سیٹ ۳۵ ۔ دیکھیں اور لکھیں", [
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ آگے", "آگے"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ نیچے", "نیچے"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ اوپر", "اوپر"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ زیادہ", "زیادہ"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ کم", "کم"],
          ]],
          ["سیٹ ۳۵ ۔ جگہ اور گنتی", [
            ["قطار میں علی سب سے پہلے ہے۔ لفظ چنیں۔ علی سب سے ___ ہے۔ (آگے، پیچھے)", "آگے"],
            ["کرسی کے نیچے ایک گیند بنائیں۔ اس کی جگہ بتانے والا لفظ لکھیں۔", "نیچے۔ گیند کرسی کے نیچے بنی ہو۔"],
            ["ڈبے کے اوپر ایک تارا بنائیں۔ اس کی جگہ بتانے والا لفظ لکھیں۔", "اوپر۔ تارا ڈبے کے اوپر بنا ہو۔"],
            ["ایک طرف چار نقطے اور دوسری طرف دو نقطے بنائیں۔ چار نقطوں کے پاس کم لکھیں یا زیادہ؟", "زیادہ"],
            ["ایک طرف ایک سیب اور دوسری طرف تین سیب بنائیں۔ ایک سیب کے پاس کم لکھیں یا زیادہ؟", "کم"],
          ]],
          ["سیٹ ۳۵ ۔ اشاروں سے لکھیں", [
            ["پیچھے کا الٹ لکھیں۔ پھر اس لفظ سے ایک جملہ بنائیں۔", "آگے۔ مثال۔ علی آگے چلا۔"],
            ["میز اور اس کے نیچے کتاب بنائیں۔ تصویر کے بارے میں ایک جملہ لکھیں۔", "مثال۔ کتاب میز کے نیچے ہے۔"],
            ["لفظ اوپر سے بتائیں کہ پنکھا کہاں ہے۔", "مثال۔ پنکھا میرے اوپر ہے۔"],
            ["ایک بچے کے پاس پانچ کنچے ہیں اور دوسرے کے پاس دو۔ زیادہ کا لفظ لگا کر ایک جملہ لکھیں۔", "مثال۔ پہلے بچے کے پاس زیادہ کنچے ہیں۔"],
            ["ایک بچے کے پاس دو کنچے ہیں اور دوسرے کے پاس چار۔ کم کا لفظ لگا کر ایک جملہ لکھیں۔", "مثال۔ پہلے بچے کے پاس کم کنچے ہیں۔"],
          ]],
        ],
      },
      {
        id: "urdu-sight-38", skill: "سیٹ ۳۸ میں موسم اور آسمان کے الفاظ لکھنا",
        editions: [
          ["سیٹ ۳۸ ۔ دیکھیں اور لکھیں", [
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ بارش", "بارش"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ بادل", "بادل"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ ہوا", "ہوا"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ سورج", "سورج"],
            ["لفظ پڑھیں۔ نمونے پر قلم پھیریں، پھر خود لکھیں۔ تارا", "تارا"],
          ]],
          ["سیٹ ۳۸ ۔ اشارہ پڑھیں", [
            ["آسمان سے پانی کے قطرے گر رہے ہیں۔ کیا ہو رہی ہے؟ (بارش، ہوا)", "بارش"],
            ["آسمان پر روئی جیسی سفید چیز دکھائی دیتی ہے۔ لفظ چنیں۔ (بادل، تارا)", "بادل"],
            ["پتے ہل رہے ہیں۔ کیا چل رہی ہے؟ (ہوا، بارش)", "ہوا"],
            ["دن میں ہمیں روشنی اور گرمی کس سے ملتی ہے؟ (سورج، بادل)", "سورج"],
            ["رات کو دور آسمان پر ایک چھوٹا روشن نقطہ چمک رہا ہے۔ لفظ چنیں۔ (تارا، ہوا)", "تارا"],
          ]],
          ["سیٹ ۳۸ ۔ موسم کی باتیں", [
            ["لفظ بارش سے بتائیں کہ چھتری کب کھولتے ہیں۔", "مثال۔ بارش میں چھتری کھولتے ہیں۔"],
            ["بادل کی ایک تصویر بنائیں۔ اس کے لیے لفظ بادل والا ایک جملہ لکھیں۔", "مثال۔ بادل آسمان پر ہے۔"],
            ["لفظ ہوا سے ایسا جملہ لکھیں جس میں پتے بھی ہوں۔", "مثال۔ ہوا سے پتے ہلے۔"],
            ["لفظ سورج سے صبح کا ایک جملہ بنائیں۔", "مثال۔ صبح سورج نکلتا ہے۔"],
            ["رات کے بارے میں ایک جملہ لکھیں۔ اس میں لفظ تارا ہو۔", "مثال۔ رات کو ایک تارا چمکا۔"],
          ]],
        ],
      },
    ],
  },
];

const levels = [
  { id: "supported", label: "Supported practice" },
  { id: "independent", label: "Independent practice" },
  { id: "challenge", label: "Challenge and revision" },
];

export const studyPilot: StudyPilotSheet[] = courses.flatMap(({ skills, ...course }) =>
  skills.flatMap(({ id, skill, editions }) =>
    editions.map(([title, prompts], index) => ({
      ...course,
      id: `${id}-${levels[index].id}`,
      title,
      skill,
      level: levels[index].label,
      questions: prompts.map(([question]) => question),
      answers: prompts.map(([, answer]) => answer),
    })),
  ),
);
