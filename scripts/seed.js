const dns = require('dns');
dns.setServers(['8.8.8.8', '1.1.1.1']);
const { Client } = require('pg');
const bcrypt = require('bcryptjs');

async function seedData() {
  const hostname = 'ep-broad-leaf-bikumm6b-pooler.c-5.ap-southeast-1.aws.neon.tech';
  dns.resolve4(hostname, async (err, addresses) => {
    if (err || !addresses.length) return console.error('DNS error:', err);

    const client = new Client({
      user: 'neondb_owner',
      password: 'npg_qxG4o0hLKzia',
      host: addresses[0],
      port: 5432,
      database: 'neondb',
      ssl: { rejectUnauthorized: false, servername: hostname }
    });

    await client.connect();
    console.log('Connected to Neon DB for seeding sample clinical data...');

    try {
      await client.query('BEGIN');

      // 1. Clean existing sample data
      await client.query('DELETE FROM patient_files');
      await client.query('DELETE FROM prescriptions');
      await client.query('DELETE FROM lab_orders');
      await client.query('DELETE FROM payments');
      await client.query('DELETE FROM appointments');
      await client.query('DELETE FROM cases');
      await client.query('DELETE FROM appointment_requests');
      await client.query('DELETE FROM patients');
      await client.query('DELETE FROM user_branches');
      await client.query('DELETE FROM users');
      await client.query('DELETE FROM branches');
      await client.query('DELETE FROM roles');
      await client.query('DELETE FROM tenant_settings');
      await client.query('DELETE FROM tenants');

      // 2. Create Tenant
      const tenantRes = await client.query(
        "INSERT INTO tenants (name, slug) VALUES ('SmileArk Dental Clinic', 'smileark-dental') RETURNING id"
      );
      const tenantId = tenantRes.rows[0].id;

      // 3. Tenant Settings
      const features = {
        enable_lab_orders: true,
        enable_prescriptions: true,
        enable_xray_storage: true,
        enable_whatsapp_receipts: true,
        enable_online_requests: true,
        enable_instalments: true
      };

      await client.query(
        `INSERT INTO tenant_settings (tenant_id, brand_name, primary_color, secondary_color, rx_header_text, invoice_footer_text, features)
         VALUES ($1, 'SmileArk Dental Clinic', '#0D9488', '#0284C7', 'SmileArk Dental Clinic - Dr. Arkopaul Das', 'Painless biomimetic dental care across Kolkata.', $2::jsonb)`,
        [tenantId, JSON.stringify(features)]
      );

      // 4. Role
      const roleRes = await client.query(
        "INSERT INTO roles (tenant_id, name, is_system, permissions) VALUES ($1, 'Tenant Owner', true, '[\"*\"]') RETURNING id",
        [tenantId]
      );
      const roleId = roleRes.rows[0].id;

      // 5. Branches
      const b1 = await client.query(
        "INSERT INTO branches (tenant_id, name, code, address, phone) VALUES ($1, 'Bowbazar Branch', 'BW', 'Sealdah/Bowbazar, Kolkata', '9830000001') RETURNING id",
        [tenantId]
      );
      const b2 = await client.query(
        "INSERT INTO branches (tenant_id, name, code, address, phone) VALUES ($1, 'Manicktala Branch', 'MK', 'Rajabazar/Manicktala, Kolkata', '9830000002') RETURNING id",
        [tenantId]
      );
      const branchBowbazarId = b1.rows[0].id;
      const branchManicktalaId = b2.rows[0].id;

      // 6. Admin User / Doctor
      const hashedPassword = await bcrypt.hash('SecurePassword123!', 10);
      const userRes = await client.query(
        `INSERT INTO users (tenant_id, name, phone, email, password_hash, role_id)
         VALUES ($1, 'Dr. Arkopaul Das', '9830012345', 'doctor@smileark.in', $2, $3) RETURNING id`,
        [tenantId, hashedPassword, roleId]
      );
      const userId = userRes.rows[0].id;

      // Link User to Both Branches
      await client.query("INSERT INTO user_branches (user_id, branch_id) VALUES ($1, $2)", [userId, branchBowbazarId]);
      await client.query("INSERT INTO user_branches (user_id, branch_id) VALUES ($1, $2)", [userId, branchManicktalaId]);

      // Update Tenant Owner Reference
      await client.query("UPDATE tenants SET owner_user_id = $1 WHERE id = $2", [userId, tenantId]);

      // 7. Patients
      const p1 = await client.query(
        `INSERT INTO patients (tenant_id, primary_branch_id, pt_code, name, phone, age, sex, allergies, medical_history)
         VALUES ($1, $2, 'BW-0001', 'Rahul Sharma', '9830090001', 28, 'male', 'Penicillin', 'No systemic illness') RETURNING id`,
        [tenantId, branchBowbazarId]
      );
      const p2 = await client.query(
        `INSERT INTO patients (tenant_id, primary_branch_id, pt_code, name, phone, age, sex, allergies, medical_history)
         VALUES ($1, $2, 'BW-0002', 'Meena Joshi', '9830090002', 45, 'female', 'Latex', 'Hypertension controlled') RETURNING id`,
        [tenantId, branchBowbazarId]
      );
      const p3 = await client.query(
        `INSERT INTO patients (tenant_id, primary_branch_id, pt_code, name, phone, age, sex, allergies, medical_history)
         VALUES ($1, $2, 'MK-0001', 'Arjun Mehta', '9830090003', 19, 'male', '', 'Orthodontic patient') RETURNING id`,
        [tenantId, branchManicktalaId]
      );
      const p4 = await client.query(
        `INSERT INTO patients (tenant_id, primary_branch_id, pt_code, name, phone, age, sex, allergies, medical_history)
         VALUES ($1, $2, 'BW-0003', 'Rutuja Kulkarni', '9830090004', 32, 'female', '', '') RETURNING id`,
        [tenantId, branchBowbazarId]
      );

      const patient1Id = p1.rows[0].id;
      const patient2Id = p2.rows[0].id;
      const patient3Id = p3.rows[0].id;
      const patient4Id = p4.rows[0].id;

      // 8. Cases
      const c1 = await client.query(
        `INSERT INTO cases (tenant_id, patient_id, title, notes, total_cost, status)
         VALUES ($1, $2, 'Root Canal Treatment & Crown', 'Biomimetic RCT #36 with Zirconia Crown', 9000.00, 'open') RETURNING id`,
        [tenantId, patient1Id]
      );
      const c2 = await client.query(
        `INSERT INTO cases (tenant_id, patient_id, title, notes, total_cost, status)
         VALUES ($1, $2, 'Full Mouth Scaling & Denture', 'Upper complete acrylic denture', 12000.00, 'open') RETURNING id`,
        [tenantId, patient2Id]
      );
      const c3 = await client.query(
        `INSERT INTO cases (tenant_id, patient_id, title, notes, total_cost, status)
         VALUES ($1, $2, 'Braces / Aligners Treatment', 'Clear aligner 12-month plan', 35000.00, 'open') RETURNING id`,
        [tenantId, patient3Id]
      );

      const case1Id = c1.rows[0].id;
      const case2Id = c2.rows[0].id;
      const case3Id = c3.rows[0].id;

      // 9. Appointments
      const todayISO = new Date().toISOString().split('T')[0];
      const today11AM = `${todayISO}T11:00:00Z`;
      const today2PM = `${todayISO}T14:00:00Z`;
      const today3PM = `${todayISO}T15:00:00Z`;

      await client.query(
        `INSERT INTO appointments (tenant_id, branch_id, case_id, patient_id, doctor_id, treatment, scheduled_at, duration_minutes, notes, status)
         VALUES ($1, $2, $3, $4, $5, 'RCT obturation', $6, 45, 'Obturation #36 completed cleanly', 'scheduled')`,
        [tenantId, branchBowbazarId, case1Id, patient1Id, userId, today11AM]
      );

      await client.query(
        `INSERT INTO appointments (tenant_id, branch_id, case_id, patient_id, doctor_id, treatment, scheduled_at, duration_minutes, notes, status)
         VALUES ($1, $2, $3, $4, $5, 'Consultation', $6, 30, 'Sharp pain in lower molars', 'arrived')`,
        [tenantId, branchBowbazarId, case2Id, patient2Id, userId, today2PM]
      );

      await client.query(
        `INSERT INTO appointments (tenant_id, branch_id, case_id, patient_id, doctor_id, treatment, scheduled_at, duration_minutes, notes, status)
         VALUES ($1, $2, $3, $4, $5, 'Braces Adjustment', $6, 30, 'Monthly wire tightening', 'scheduled')`,
        [tenantId, branchManicktalaId, case3Id, patient3Id, userId, today3PM]
      );

      // 10. Payments
      await client.query(
        `INSERT INTO payments (tenant_id, branch_id, patient_id, case_id, receipt_no, amount, mode, notes, recorded_by_user_id)
         VALUES ($1, $2, $3, $4, 'RC-00001', 4000.00, 'upi', 'RCT first instalment via GPay', $5)`,
        [tenantId, branchBowbazarId, patient1Id, case1Id, userId]
      );

      await client.query(
        `INSERT INTO payments (tenant_id, branch_id, patient_id, case_id, receipt_no, amount, mode, notes, recorded_by_user_id)
         VALUES ($1, $2, $3, $4, 'RC-00002', 10000.00, 'bank_transfer', 'Aligner deposit payment', $5)`,
        [tenantId, branchManicktalaId, patient3Id, case3Id, userId]
      );

      // 11. Lab Orders
      await client.query(
        `INSERT INTO lab_orders (tenant_id, branch_id, patient_id, order_no, item_type, shade, lab_name, due_date, status, notes)
         VALUES ($1, $2, $3, 'LB-00001', 'Zirconia Crown #36', 'A2', 'DentCraft Dental Lab', CURRENT_DATE + INTERVAL '3 days', 'at_lab', 'Pre-op IOPA attached')`,
        [tenantId, branchBowbazarId, patient1Id]
      );

      // 12. Prescriptions
      const rxMeds = [
        { medicine: "Amoxicillin 500mg", dosage: "1 cap", timing: "Three times daily after food", duration: "5 days" },
        { medicine: "Zerodol-SP", dosage: "1 tab", timing: "Twice daily after food", duration: "3 days" },
        { medicine: "Hexidine Mouthwash", dosage: "10ml", timing: "Rinse for 1 min twice daily", duration: "7 days" }
      ];

      await client.query(
        `INSERT INTO prescriptions (tenant_id, patient_id, doctor_id, diagnosis, medications)
         VALUES ($1, $2, $3, 'Acute Irreversible Pulpitis #36', $4::jsonb)`,
        [tenantId, patient1Id, userId, JSON.stringify(rxMeds)]
      );

      // 13. Online Requests
      await client.query(
        `INSERT INTO appointment_requests (tenant_id, branch_id, name, phone, preferred_date, timeslot, status)
         VALUES ($1, $2, 'Suresh Iyer', '9830090005', CURRENT_DATE + INTERVAL '1 day', 'Morning', 'awaiting_confirmation')`,
        [tenantId, branchBowbazarId]
      );

      await client.query('COMMIT');
      console.log('Sample clinical data seeded successfully!');

    } catch (err) {
      await client.query('ROLLBACK');
      console.error('Seeding Error:', err);
    } finally {
      await client.end();
    }
  });
}

seedData();
