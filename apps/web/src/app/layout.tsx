import './globals.css';
import { LanguageProvider } from '@/components/language-provider';
export const metadata={title:{default:'KinéManager',template:'%s · KinéManager'},applicationName:'KinéManager',description:'Gestion sécurisée d’un cabinet de kinésithérapie',icons:{icon:'/icon.svg',shortcut:'/icon.svg'}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="fr"><body><LanguageProvider>{children}</LanguageProvider></body></html>}
