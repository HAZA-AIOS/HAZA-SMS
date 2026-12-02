'use client';
import {financialTestFixture} from '../../lib/whatsapp-test-fixtures';
export default function WhatsAppFinancialTestNotice({templateKey}:{templateKey:string}){
 const values=financialTestFixture(templateKey);if(!values)return null;
 return <div className="whatsapp-security-note"><strong>Fictional financial test — no payment requested or recorded</strong><p>This sends demonstration values only. No student balances, vouchers or payments will be created.</p><ul>{values.map((value,index)=><li key={index}>{`{{${index+1}}}: ${value}`}</li>)}</ul><label className="whatsapp-check"><input type="checkbox" name="fictionalFinancialTest" required/> I confirm this recipient agreed to receive these fictional test messages.</label></div>;
}
