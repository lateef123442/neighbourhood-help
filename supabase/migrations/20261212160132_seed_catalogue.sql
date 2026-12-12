INSERT INTO services (id, name, description, icon) VALUES
('waste', 'Waste collection', 'Household waste pickup, regular or one-off.', 'trash-outline'),
('water', 'Water delivery', 'Drinking and household water delivered.', 'water-outline'),
('market', 'Market shopping', 'A trusted shopper handles your list.', 'basket-outline'),
('gas', 'Cooking gas', 'Arrange a refill or cylinder delivery.', 'flame-outline'),
('laundry', 'Laundry', 'Pickup, wash, fold and return.', 'shirt-outline'),
('cleaning', 'Home cleaning', 'Routine or one-off home cleaning.', 'sparkles-outline'),
('plumbing', 'Plumbing', 'Leaks, blocked sinks and everyday fixes.', 'water'),
('electrical', 'Electrical repairs', 'Help with household electrical faults.', 'flash-outline'),
('parcel', 'Parcel pickup', 'Collect and deliver a parcel locally.', 'cube-outline'),
('moving', 'Lifting & moving', 'A helping hand with bulky items.', 'car-outline')
ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, description = EXCLUDED.description, icon = EXCLUDED.icon;

INSERT INTO areas (name) VALUES
('Yaba'), ('Surulere'), ('Gbagada'), ('Ikeja'), ('Lekki'), ('Maryland'), ('Victoria Island'), ('Ajah')
ON CONFLICT (name) DO UPDATE SET active = true;

