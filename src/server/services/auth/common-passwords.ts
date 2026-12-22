/**
 * Bundled list of the most common passwords (lowercased, deduplicated; ~1,700
 * entries from public breach-frequency rankings plus common patterns such as
 * season+year). No network lookups: checked locally by password-policy.ts.
 */
const RAW = `
123456 password 12345678 qwerty 123456789 12345 1234 111111 1234567 dragon 123123 baseball abc123 football monkey letmein 696969 shadow
master 666666 qwertyuiop 123321 mustang 1234567890 michael 654321 superman 1qaz2wsx 7777777 121212 000000 qazwsx 123qwe killer trustno1
jordan jennifer zxcvbnm asdfgh hunter buster soccer harley batman andrew tigger sunshine iloveyou 2000 charlie robert thomas hockey ranger
daniel starwars klaster 112233 george computer michelle jessica pepper 1111 zxcvbn 555555 11111111 131313 freedom 777777 pass maggie 159753
aaaaaa ginger princess joshua cheese amanda summer love ashley nicole chelsea biteme matthew access yankees 987654321 dallas austin thunder
taylor matrix mobilemail mom monitor monitoring montana moon moscow william corvette hello martin heather secret merlin diamond 1234qwer
gfhjkm hammer silver 222222 88888888 anthony justin test bailey q1w2e3r4t5 patrick internet scooter orange 11111 golfer cookie richard
samantha bigdog guitar jackson whatever mickey chicken sparky snoopy maverick phoenix camaro peanut morgan welcome falcon cowboy ferrari
samsung andrea smokey steelers joseph mercedes dakota arsenal eagles melissa boomer booboo spider nascar monster tigers yellow xxxxxx
123123123 gateway marina diablo bulldog qwer1234 compaq purple hardcore banana junior hannah 123654 porsche lakers iceman money cowboys
987654 london tennis 999999 ncc1701 coffee scooby 0000 miller boston q1w2e3r4 brandon yamaha chester mother forever johnny edward 333333
oliver redsox player nikita knight fender barney midnight please brandy chicago badboy slayer rangers charles angel flower bigdaddy rabbit
wizard bigdick jasper enter rachel chris steven winner adidas victoria natasha 1q2w3e4r jasmine winter prince panties marine ghbdtn fishing
cocacola casper james 232323 raiders 888888 marlboro gandalf asdfasdf crystal 87654321 12344321 golden 8675309 panther lauren angela
thx1138 angels madison winston shannon mike toyota jordan23 canada sophie apples tiger 1qazxsw2 qwe123 sandra bandit asdf1234 666 frank
iloveu 7777 hotdog chocolate george1 sammy bonnie hello123 hello1 lol123 123abc abcd1234 password1 password12 password123 passw0rd p@ssw0rd
p@ssword pa55word passwort motdepasse contrasena senha parola wachtwoord haslo salasana jelszo heslo admin admin1 admin12 admin123
administrator root toor guest user user1 login demo default changeme changeit temp temp123 test123 test1 test1234 testing qwerty1 qwerty12
qwerty123 qwertyu qwerty1234 qwert asdf asdfg asdfghjk asdfghjkl zxcv zxcvb 1q2w3e 1q2w3e4r5t 1q2w3e4r5t6y q1w2e3 qweasd qweasdzxc
qazwsxedc zaq12wsx zaq1zaq1 1qaz2wsx3edc !qaz2wsx 123qweasd 1234abcd abc12345 a1b2c3 a1b2c3d4 aa123456 123456a 123456q 12345a 12345q
a123456 a12345 q123456 1234561 1234567a 12345678a 123456789a 0123456789 01234567 0987654321 9876543210 1234554321 123454321 1122334455
11223344 1212 12121212 13131313 147258 147258369 159357 159951 456789 456123 789456 789456123 741852963 963852741 102030 101010 010101
112211 123 1234512345 112358 314159 31415926 2468 13579 135790 246810 1357924680 100200 1000000 200000 54321 4321 7654321 69696969 6969
420420 80808080 99999999 22222222 33333333 44444444 55555555 66666666 77777777 00000000 aaaaaaaa abcdef abcdefg abcdefgh abcdefghi abcd abc
qazxsw zxcvbnm1 mnbvcxz poiuytrewq lkjhgfdsa 1qaz 2wsx 3edc qwertz qwertzuiop azerty azertyuiop ytrewq trewq iloveyou1 iloveyou2 iloveu2
loveyou lovely lover loveme love123 love1 ilovegod iloveme ilovemymom imissyou princess1 babygirl babygirl1 baby babyboy angel1 sweety
sweetie sweetheart honey honey1 cutie cute beautiful pretty butterfly flowers rainbow unicorn kitty kitten hellokitty doggie puppy pussycat
bunny bubbles cupcake candy sugar cherry strawberry blueberry peaches apple orange1 lemon mango pineapple coconut pumpkin cookie1
chocolate1 vanilla caramel muffin donut pizza burger sushi pasta taco nachos cheese1 butter popcorn peanut1 jellybean lollipop snowball
snowflake snowman icecream sunshine1 sunflower moonlight starlight stars star shining sky blue red green black white silver1 gold golden1
diamond1 pearl ruby emerald sapphire crystal1 jade amber hazel violet lilly lily rose daisy tulip jasmine1 orchid poppy ivy holly mercedes1
bmw audi porsche1 ferrari1 lamborghini honda toyota1 nissan mazda subaru ford chevy chevrolet dodge jeep tesla volvo volkswagen corvette1
camaro1 mustang1 harley1 ducati kawasaki suzuki yamaha1 football1 baseball1 basketball soccer1 hockey1 tennis1 golf golfer1 boxing
wrestling cricket rugby skate skater surfer surfing snowboard skiing running swimming cycling fitness yoga dancer dancing music musician
guitar1 piano drums singer rockstar rocknroll metallica nirvana beatles eminem tupac 50cent rihanna beyonce madonna justinbieber
onedirection bts blackpink spiderman batman1 superman1 ironman hulk thor captain avengers marvel deadpool wolverine joker pokemon pikachu
charizard naruto sasuke goku dragonball onepiece luffy sonic mario luigi zelda link minecraft fortnite roblox pubg warcraft starcraft
diablo1 halo xbox playstation nintendo gamer gaming game games player1 lego legos matrix1 neo morpheus trinity starwars1 jedi yoda vader
skywalker chewbacca hogwarts harrypotter hermione gryffindor frodo gandalf1 aragorn legolas hobbit sauron mordor winteriscoming khaleesi
stark lannister batman123 superman123 michael1 jennifer1 jessica1 ashley1 amanda1 daniel1 david david1 john john1 johnson james1 robert1
william1 richard1 joseph1 thomas1 charles1 christopher chris1 matthew1 anthony1 mark mark1 donald paul paul1 steven1 andrew1 kenneth
joshua1 kevin kevin1 brian brian1 george2 edward1 ronald timothy jason jason1 jeffrey ryan ryan1 jacob jacob1 gary nicholas eric eric1
jonathan stephen larry justin1 scott scott1 brandon1 benjamin samuel frank1 gregory raymond alexander alex alex1 patrick1 jack jack1 dennis
jerry tyler tyler1 aaron jose adam adam1 henry nathan douglas zachary peter peter1 kyle walter ethan jeremy harold keith christian roger
noah gerald carl terry sean austin1 arthur lawrence jesse dylan bryan joe jordan1 billy bruce albert willie gabriel logan alan juan wayne
roy ralph randy eugene vincent russell elijah louis bobby philip johnny1 mary patricia linda barbara elizabeth susan margaret dorothy lisa
nancy karen betty helen sandra1 donna carol ruth sharon michelle1 laura sarah sarah1 kimberly deborah jessica2 shirley cynthia angela1
melissa1 brenda amy anna rebecca virginia kathleen pamela martha debra amanda2 stephanie carolyn christine marie janet catherine frances
ann joyce diane alice julie heather1 teresa doris gloria evelyn jean cheryl mildred katherine joan ashley2 judith rose1 janice kelly
nicole1 judy christina kathy theresa beverly denise tammy irene jane lori rachel1 marilyn andrea1 kathryn louise sara anne jacqueline wanda
bonnie1 julia ruby1 lois tina phyllis norma paula diana annie lillian emily emily1 robin peggy crystal2 gladys rita dawn connie florence
tracy edna tiffany carmen rosa cindy grace wendy victoria1 edith kim sherry sylvia josephine thelma shannon1 sheila ethel ellen elaine
marjorie carrie charlotte monica esther pauline emma emma1 juanita anita rhonda hazel1 amber1 eva debbie april leslie clara lucille jamie
joanne eleanor valerie danielle megan alicia suzanne michele gail bertha darlene veronica jill erin geraldine lauren1 cathy joann lorraine
lynn sally regina erica beatrice dolores bernice audrey yvonne annette june samantha1 marion dana stacy ana renee ida vivian roberta holly1
brittany melanie loretta yolanda jeanette laurie katie kristen vanessa alma sue elsie beth jeanne olivia olivia1 sophia sophia1 isabella
mia ava abigail madison1 chloe chloe1 ella lily1 zoe zoey hannah1 natalie addison lucy lucy1 maggie1 molly molly1 daisy1 bella bella1 max
max1 buddy buddy1 rocky rocky1 bear bear1 duke tucker toby jake jake1 bailey1 sadie lucky lucky1 coco oscar milo teddy teddybear winnie
lola zeus rex spike fluffy patches shadow1 smokey1 tigger1 simba nala princess2 dragon1 dragons phoenix1 griffin unicorn1 wolf wolves lion
lions eagle eagles1 falcon1 hawk tiger1 panther1 jaguar leopard cheetah cobra viper python snake shark dolphin whale turtle monkey1 donkey
horse horses pony cowboy1 cowgirl rancher farmer fisher hunter1 killer1 sniper soldier warrior samurai ninja ninja1 pirate viking knight1
wizard1 merlin1 magic magician genius smart clever crazy crazy1 insane psycho freak loser loser1 winner1 champion champ legend legendary
hero superstar rockstar1 boss bigboss master1 slave king king1 queen queen1 prince1 princesse lady lord god god1 jesus jesus1 jesuschrist
christ angel2 angels1 heaven hell devil satan demon lucifer 666666a blessed faith hope hope1 trust trust1 peace peace1 freedom1 liberty
america america1 usa usa123 canada1 mexico england london1 paris france germany berlin italy rome spain madrid brazil india china japan
tokyo russia moscow1 australia sydney newyork new york chicago1 boston1 texas dallas1 houston florida miami california losangeles vegas
lasvegas hawaii alaska seattle denver atlanta phoenix2 detroit cleveland pittsburgh philly brooklyn bronx manhattan hollywood rangers1
yankees1 redsox1 mets cubs dodgers giants jets patriots packers steelers1 cowboys1 eagles2 broncos raiders1 chiefs bears lakers1 celtics
bulls knicks heat warriors spurs liverpool chelsea1 arsenal1 manchester manutd barcelona realmadrid juventus milan bayern ronaldo messi
neymar zidane beckham pele maradona jordan2 kobe lebron shaq tiger2 tigerwoods federer nadal serena summer1 summer2 winter1 spring autumn
fall january february march april1 may june1 july august september october november december monday friday sunday saturday weekend holiday
christmas xmas newyear easter halloween birthday happy happy1 happyday smile smile1 funny fun party partytime cool cool1 coolguy whatever1
nothing something anything everything secret1 secret123 private hidden mystery unknown nobody somebody anybody letmein1 letmein123 welcome1
welcome123 hello2 hi hey hiya hola bonjour ciao aloha namaste goodbye bye thankyou thanks please1 sorry yes no maybe okay ok fuckyou
fuckyou1 fuck fuckme fuckoff shit bitch asshole bastard dick pussy sex sexy sexy1 hot hottie horny naughty kiss kisses hugs cuddles darling
dearest beloved forever1 always together family family1 mommy daddy mom1 dad1 mother1 father brother sister friend friends bestfriend bff
friendship computer1 laptop internet1 google yahoo hotmail gmail facebook twitter instagram myspace youtube tiktok snapchat whatsapp skype
linkedin amazon apple1 iphone android samsung1 windows microsoft linux ubuntu mac macbook ipad nokia sony dell hp lenovo intel nvidia
oracle cisco database server network wifi wireless router modem hacker hacking hacked security secure system system1 access1 accessdenied
letmeinnow opensesame password! password01 password2 password3 password7 password9 passpass pass123 pass1234 pass1 mypassword mypass
newpassword newpass oldpassword nopassword yourpassword thepassword secretpassword supersecret topsecret qwerty! 123456! !@#$%^&* !@#$%^
1q2w3e! zaq!2wsx q1w2e3r4! changeme1 changeme123 welcome! letmein! admin! admin2020 admin2021 admin2022 admin2023 admin2024 admin2025
admin2026 summer2020 summer2021 summer2022 summer2023 summer2024 summer2025 summer2026 winter2020 winter2021 winter2022 winter2023
winter2024 winter2025 winter2026 spring2024 spring2025 autumn2024 fall2024 password2020 password2021 password2022 password2023 password2024
password2025 password2026 2020 2021 2022 2023 2024 2025 2026 1990 1991 1992 1993 1994 1995 1996 1997 1998 1999 2001 2002 2003 2004 2005
2010 1980 1985 1987 1988 1989 company company1 company123 office work work123 business money1 money123 cash dollar dollars rich million
billion bitcoin crypto ethereum wallet bank banking finance invest stock trader market marketing sales manager manager1 director president
ceo boss1 employee staff support support1 helpdesk service services customer client project project1 develop developer dev devops engineer
engineering coder coding programmer program python1 java javascript php perl golang rust react angular node nodejs mongodb mysql postgres
redis docker kubernetes cloud aws azure firebase vercel github gitlab bitbucket jenkins jira confluence slack zoom teams outlook office365
sharepoint qwerty2024 abc123456 abcabc abcabc123 aaa111 aaa123 qqq111 qqqqqq wwwwww zzzzzz xxxxxxxx 1a2b3c 1a2b3c4d 1q1q1q 1w2w3w q1q1q1
a1a1a1 z1z1z1 1z2x3c zxc123 zxcasdqwe asd123 asdasd asdqwe qweqwe qwe qweasd123 abcde12345 12qwaszx 1qa2ws3ed qwaszx 1234qwerasdf asdf;lkj
jkl; ;lkjhgf poiuyt mnbvcx lkjhgf 147852369 321654987 963258741 852456 258456 147896 987456 951753 753951 357159 159753a 12345678910
11111111111 123456123456 121212121 123123q 111222 111222333 112233445566 987654321a 123698745 1234567899 123456780 1234567809 12qw12qw
12341234 43214321 56785678 password1! passw0rd! p@ssw0rd1 p@$$w0rd qwerty123! monkey123 dragon123 charlie1 shadow123 master123 autumn2025
`;

export const COMMON_PASSWORDS: ReadonlySet<string> = new Set(RAW.split(/\s+/).filter(Boolean));
